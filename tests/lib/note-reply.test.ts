import { describe, expect, it } from "vitest";
import { authSummary, emailAddress, senderVerified, extractReply, newReplyToken, replyAddress, replyToken, replyToHtml } from "@/lib/note-reply";

describe("reply addresses", () => {
  it("builds and reads back the reply address for a thread", () => {
    const t = newReplyToken();
    expect(t).toMatch(/^[a-z0-9]{24}$/);
    expect(newReplyToken()).not.toBe(t);
    const addr = replyAddress(t, "reply.pmilighthouse.app");
    expect(addr).toBe(`reply+${t}@reply.pmilighthouse.app`);
    expect(replyToken([`"PM Central" <${addr.toUpperCase()}>`], "reply.pmilighthouse.app")).toBe(t);
  });

  it("ignores other addresses and other domains", () => {
    expect(replyToken(["paul@pmilighthouse.com"], "reply.pmilighthouse.app")).toBeNull();
    expect(replyToken(["reply+abcdefghijklmnopqrstuvwx@evil.com"], "reply.pmilighthouse.app")).toBeNull();
    expect(replyToken(["reply+short@reply.pmilighthouse.app"], "reply.pmilighthouse.app")).toBeNull();
  });

  it("pulls the address out of a From line", () => {
    expect(emailAddress('"Paul Landman" <Paul@PMILighthouse.com>')).toBe("paul@pmilighthouse.com");
    expect(emailAddress("jasper@pmilighthouse.com")).toBe("jasper@pmilighthouse.com");
  });
});

describe("extractReply", () => {
  it("keeps only the new text above a Gmail-style quote", () => {
    const text = "Yes, go ahead with the repair.\n\nThanks\n\nOn Mon, Dec 7, 2026 at 9:02 AM PMI Lighthouse <\nreply+abc@reply.pmilighthouse.app> wrote:\n> Owner approved?\n> more";
    expect(extractReply(text)).toBe("Yes, go ahead with the repair.\n\nThanks");
  });

  it("cuts Outlook's From/Sent block and the separator line", () => {
    expect(extractReply("Approved.\r\n\r\n________________________________\r\nFrom: PMI Lighthouse\r\nSent: Monday\r\nSubject: x")).toBe("Approved.");
    expect(extractReply("Approved.\n\nFrom: PMI Lighthouse <x@y.com>\nSent: Monday, December 7\nTo: Paul")).toBe("Approved.");
    expect(extractReply("Approved.\n-----Original Message-----\nblah")).toBe("Approved.");
  });

  it("drops the signature and 'Sent from my iPhone'", () => {
    expect(extractReply("Call the plumber\n\nSent from my iPhone")).toBe("Call the plumber");
    expect(extractReply("Call the plumber\n-- \nPaul Landman\nPMI")).toBe("Call the plumber");
  });

  it("drops a signature with no '--' line: the sender's name and the contact lines under it", () => {
    const sig = "Yes, go ahead with the repair.\n\nThanks,\nPaul Landman\nOwner | PMI Lighthouse\nO: (631) 555-0142 | C: 631.555.0199\npaul@pmilighthouse.com\nwww.pmilighthouse.com\n123 Main Street, Suite 4, Huntington, NY 11743";
    expect(extractReply(sig, "Paul Landman")).toBe("Yes, go ahead with the repair.\n\nThanks,");
    // First name only, after an Outlook-style quote cut.
    expect(extractReply("Approved.\n\nPaul\nPMI Lighthouse\n631-555-0142\n\nFrom: PMI Lighthouse\nSent: Monday", "Paul Landman")).toBe("Approved.");
  });

  it("drops a trailing block of contact lines even without the name", () => {
    expect(extractReply("Done, invoice attached.\n\nPMI Lighthouse\nOffice: 631-555-0142\nwww.pmilighthouse.com", "Paul Landman")).toBe(
      "Done, invoice attached."
    );
  });

  it("leaves the message alone when it's not a signature", () => {
    // A phone number or the name inside the message itself stays.
    expect(extractReply("Call the tenant at 631-555-0142 before 5pm.", "Paul Landman")).toBe("Call the tenant at 631-555-0142 before 5pm.");
    expect(extractReply("Paul said the roof is fine.\nPlease close it out.", "Paul Landman")).toBe("Paul said the roof is fine.\nPlease close it out.");
    expect(extractReply("ok", "Paul Landman")).toBe("ok");
  });

  it("stops at the first quoted line", () => {
    expect(extractReply("ok\n> old")).toBe("ok");
  });

  it("returns empty for a reply with nothing new", () => {
    expect(extractReply("\n\nOn Mon, Dec 7, 2026, X wrote:\n> hi")).toBe("");
  });
});

describe("replyToHtml", () => {
  it("turns the reply into safe paragraphs", () => {
    expect(replyToHtml("Yes <b>now</b>\n\nThanks")).toBe("<p>Yes &lt;b&gt;now&lt;/b&gt;</p><p></p><p>Thanks</p>");
  });
});

describe("senderVerified (spoofed sender check)", () => {
  const from = "paul@pmilighthouse.com";
  it("passes on DMARC or DKIM that matches the sender's domain", () => {
    expect(senderVerified({ "Authentication-Results": "mx.resend.com; dkim=pass header.d=pmilighthouse.com; spf=pass" }, from)).toBe(true);
    expect(senderVerified({ "authentication-results": "mx; spf=fail; dmarc=pass (p=NONE) header.from=PMILighthouse.com" }, from)).toBe(true);
  });
  it("fails on SPF alone or DKIM from another domain (a forged From)", () => {
    expect(senderVerified({ "authentication-results": "mx; spf=pass smtp.mailfrom=attacker.com" }, from)).toBe(false);
    expect(senderVerified({ "authentication-results": "mx; dkim=pass header.d=attacker.com; dmarc=fail header.from=pmilighthouse.com" }, from)).toBe(false);
    expect(senderVerified({ "authentication-results": "mx; dkim=pass header.d=evilpmilighthouse.com" }, from)).toBe(false);
  });
  it("passes on SPF for the sender's own domain (what DMARC accepts) — e.g. Google Workspace without DKIM or DMARC set up", () => {
    expect(
      senderVerified({ "authentication-results": "mx.resend.com; dkim=pass header.d=pmilighthouse-com.20230601.gappssmtp.com; spf=pass (sender IP is 209.85.1.1) smtp.mailfrom=Paul@PMILighthouse.com; dmarc=none" }, from)
    ).toBe(true);
    expect(senderVerified({ "authentication-results": "mx; spf=pass smtp.mailfrom=pmilighthouse.com" }, from)).toBe(true);
  });
  it("SPF for another or look-alike domain doesn't count", () => {
    expect(senderVerified({ "authentication-results": "mx; spf=pass smtp.mailfrom=paul@evilpmilighthouse.com" }, from)).toBe(false);
    expect(senderVerified({ "authentication-results": "mx; spf=pass smtp.mailfrom=paul@pmilighthouse.com.evil.io" }, from)).toBe(false);
    expect(senderVerified({ "authentication-results": "mx; spf=softfail smtp.mailfrom=paul@pmilighthouse.com" }, from)).toBe(false);
  });
  it("an explicit DMARC fail for the sender's domain wins over SPF", () => {
    expect(
      senderVerified({ "authentication-results": "mx; spf=pass smtp.mailfrom=paul@pmilighthouse.com; dmarc=fail header.from=pmilighthouse.com" }, from)
    ).toBe(false);
  });
  it("fails when the checks failed or there's no header", () => {
    expect(senderVerified({ "authentication-results": "x; dkim=fail header.d=pmilighthouse.com; dmarc=fail" }, from)).toBe(false);
    expect(senderVerified({}, from)).toBe(false);
    expect(senderVerified(null, from)).toBe(false);
  });
});

describe("authSummary (log line when a reply is rejected)", () => {
  it("lists each check's result without email addresses", () => {
    expect(
      authSummary({ "Authentication-Results": "mx.resend.com; dkim=pass header.d=x.gappssmtp.com; spf=pass smtp.mailfrom=paul@pmilighthouse.com; dmarc=none" })
    ).toBe("dkim=pass header.d=x.gappssmtp.com; spf=pass smtp.mailfrom=<email>; dmarc=none");
    expect(authSummary(null)).toBe("no Authentication-Results header");
  });
});

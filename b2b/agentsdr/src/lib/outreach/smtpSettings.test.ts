import { describe, expect, test } from "bun:test";
import { mailboxRows, securityOf, settingsFor } from "./smtpSettings";

describe("a sheet of mailboxes", () => {
  test("reads usual headers, and says which lines it left out", () => {
    const { rows, problems } = mailboxRows([["Email Address", "SMTP Password", "First Name", "Last Name", "Daily limit"], ["A@x.sk", "with space", "Anna", "Nová", "30"], ["bad", "x"], ["b@x.sk", ""], ["a@x.sk", "y"], ["", ""]]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ email: "a@x.sk", password: "with space", name: "Anna Nová", dailyLimit: 30 });
    expect(problems.map((p) => p.line)).toEqual([3, 4, 5]);
  });
  test("needs an email and a password column", () => {
    expect(() => mailboxRows([["name"], ["x"]])).toThrow("email");
    expect(() => mailboxRows([["email"], ["x@y.sk"]])).toThrow("password");
  });
});

describe("servers", () => {
  const row = mailboxRows([["email", "password", "smtp_host", "smtp_port"], ["a@x.sk", "p", "smtp.x.sk", "587"]]).rows[0];
  test("587 is STARTTLS even where the sheet says TLS", () => {
    expect(securityOf("TLS", 587)).toBe("starttls");
    expect(securityOf("", 465)).toBe("ssl");
    expect(settingsFor(row, null)).toMatchObject({ smtpPort: 587, smtpSecurity: "starttls", smtpUser: "a@x.sk", imapHost: null });
  });
  test("only mail ports, and only server names", () => {
    expect(() => settingsFor({ ...row, smtpPort: 5432 }, null)).toThrow("5432");
    expect(() => settingsFor({ ...row, smtpHost: "a/b" }, null)).toThrow("server name");
    expect(() => settingsFor({ ...row, smtpHost: null }, null)).toThrow("couldn't be found");
  });
});

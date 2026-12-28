import { describe, expect, it } from "vitest";
import { normaliseHeader, parseCsv, parseCsvWithHeader, toCsv } from "@/lib/csv";

describe("parseCsv", () => {
  it("parses simple LF rows and ignores empty lines", () => {
    expect(parseCsv("a,b\n1,2\n\n3,4\n")).toEqual([
      ["a", "b"],
      ["1", "2"],
      ["3", "4"],
    ]);
  });

  it("handles CRLF, a UTF-8 BOM and a missing trailing newline", () => {
    expect(parseCsv("\uFEFFcode,name\r\nIT101,Intro\r\nIT102,Data")).toEqual([
      ["code", "name"],
      ["IT101", "Intro"],
      ["IT102", "Data"],
    ]);
  });

  it("parses quoted fields containing commas, quotes and newlines", () => {
    const text = 'title,note\r\n"Lecture, part 1","She said ""hello"""\r\n"Line\nbreak",plain\r\n';
    expect(parseCsv(text)).toEqual([
      ["title", "note"],
      ["Lecture, part 1", 'She said "hello"'],
      ["Line\nbreak", "plain"],
    ]);
  });

  it("returns no rows for blank input", () => {
    expect(parseCsv("")).toEqual([]);
    expect(parseCsv("\n\r\n  \n")).toEqual([]);
  });
});

describe("parseCsvWithHeader", () => {
  it("normalises header names and trims values", () => {
    const { headers, records } = parseCsvWithHeader(
      "Full Name, E-mail ,registration-no\n  Amal Perera , amal@example.com ,IT/2024/001\n",
    );
    expect(headers).toEqual(["full_name", "e_mail", "registration_no"]);
    expect(records).toEqual([
      {
        line: 2,
        values: {
          full_name: "Amal Perera",
          e_mail: "amal@example.com",
          registration_no: "IT/2024/001",
        },
      },
    ]);
  });

  it("pads short rows with empty strings and ignores extra cells", () => {
    const { records } = parseCsvWithHeader("a,b,c\n1,2\n1,2,3,4\n");
    expect(records[0]).toEqual({ line: 2, values: { a: "1", b: "2", c: "" } });
    expect(records[1]).toEqual({ line: 3, values: { a: "1", b: "2", c: "3" } });
  });

  it("reports the physical line number of each record", () => {
    const { records } = parseCsvWithHeader('a,b\n"multi\nline",1\nlast,2\n');
    expect(records.map((r) => r.line)).toEqual([2, 4]);
  });

  it("rejects duplicate and empty headers", () => {
    expect(() => parseCsvWithHeader("code, Code \nIT101,IT102\n")).toThrow(
      /duplicate column: "code"/,
    );
    expect(() => parseCsvWithHeader("code,,name\nIT101,x,Intro\n")).toThrow(
      /empty column name/,
    );
  });

  it("returns empty results for empty input", () => {
    expect(parseCsvWithHeader("")).toEqual({ headers: [], records: [] });
  });

  it("normalises a single header the same way", () => {
    expect(normaliseHeader("  Student-ID ")).toBe("student_id");
  });
});

describe("toCsv", () => {
  it("quotes cells containing commas, quotes or newlines", () => {
    expect(toCsv([["plain", "a,b", 'say "hi"', "line\nbreak"]])).toBe(
      'plain,"a,b","say ""hi""","line\nbreak"\r\n',
    );
  });

  it("renders null/undefined as empty and dates as ISO instants", () => {
    expect(
      toCsv([[null, undefined, new Date("2026-12-21T02:30:00.000Z"), 42]]),
    ).toBe(',,2026-12-21T02:30:00.000Z,42\r\n');
  });

  it("neutralises spreadsheet formula injection", () => {
    const csv = toCsv([["=SUM(A1:A2)", "+1", "-cmd", "@import", "\t=1", "safe"]]);
    expect(csv).toBe("'=SUM(A1:A2),'+1,'-cmd,'@import,'\t=1,safe\r\n");
  });

  it("round-trips quoted values through parseCsv", () => {
    const rows = [
      ["title", "note"],
      ["Lecture, part 1", 'She said "hello"'],
    ];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });
});

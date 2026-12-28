"use client";

import Link from "next/link";
import { ArrowUpRight, CalendarClock, CheckCircle2, Clock, MapPin, Users } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/ui";
import { formatColomboDateRange, formatMinutes } from "@/lib/time";
import type { ClashPair } from "@/types/api";

export function clashKindMeta(kind: ClashPair["kind"]): { label: string; tone: BadgeTone; explain: string } {
  if (kind === "BOTH") {
    return {
      label: "Students + lecturer",
      tone: "rose",
      explain: "Shared students are enrolled in both sessions and the same lecturer teaches both.",
    };
  }
  if (kind === "LECTURER") {
    return { label: "Lecturer", tone: "violet", explain: "The same lecturer is assigned to both sessions." };
  }
  return { label: "Shared students", tone: "rose", explain: "Students are enrolled in both of these sessions." };
}

export function ClashPairCard({
  pair,
  linkOfferings = false,
}: {
  pair: ClashPair;
  linkOfferings?: boolean;
}) {
  const meta = clashKindMeta(pair.kind);
  const side = (label: "A" | "B", item: ClashPair["a"]) => (
    <div className="flex min-w-0 items-start gap-3">
      <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md bg-slate-100 text-[11px] font-semibold text-slate-500">
        {label}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Badge tone="indigo">{item.courseCode}</Badge>
          <span className="text-sm font-semibold text-slate-900">{item.title}</span>
          <span className="text-xs text-slate-400">
            {item.typeLabel} · {item.section}
          </span>
        </div>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1">
            <CalendarClock className="size-3.5" aria-hidden />
            {formatColomboDateRange(item.startAt, item.endAt)}
          </span>
          {item.location ? (
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-3.5" aria-hidden />
              {item.location}
            </span>
          ) : null}
          {item.lecturerName ? <span>Lecturer: {item.lecturerName}</span> : null}
        </p>
      </div>
      {linkOfferings ? (
        <Link
          href={`/offerings/${item.offeringId}`}
          className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-indigo-600 hover:bg-indigo-50"
        >
          Offering <ArrowUpRight className="size-3.5" aria-hidden />
        </Link>
      ) : null}
    </div>
  );

  return (
    <article className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="space-y-3">
        {side("A", pair.a)}
        <div className="ml-9 flex items-center gap-2" aria-hidden>
          <span className="h-px flex-1 bg-slate-200" />
          <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 ring-1 ring-rose-200 ring-inset">
            overlaps by {formatMinutes(pair.overlapMinutes)}
          </span>
          <span className="h-px flex-1 bg-slate-200" />
        </div>
        {side("B", pair.b)}
      </div>

      <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
        <Badge tone={meta.tone}>{meta.label}</Badge>
        {pair.kind !== "LECTURER" ? (
          <span className="inline-flex items-center gap-1 text-xs text-slate-600">
            <Users className="size-3.5 text-slate-400" aria-hidden />
            {pair.affectedStudentCount} affected student
            {pair.affectedStudentCount === 1 ? "" : "s"}
          </span>
        ) : null}
        <span className="inline-flex items-center gap-1 text-xs text-slate-500">
          <Clock className="size-3.5 text-slate-400" aria-hidden />
          Overlap {formatMinutes(pair.overlapMinutes)}
        </span>
        {pair.hasOverride ? (
          <Badge tone="amber" icon={CheckCircle2}>
            Override on record
          </Badge>
        ) : (
          <Badge tone="outline">No override</Badge>
        )}
        <span className="ml-auto text-xs text-slate-400">{meta.explain}</span>
      </div>

      {pair.affectedStudents.length > 0 ? (
        <details className="group mt-2 text-xs text-slate-600">
          <summary className="cursor-pointer list-none font-medium text-indigo-600 hover:text-indigo-800">
            View affected students ({pair.affectedStudents.length})
          </summary>
          <ul className="mt-2 grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-3">
            {pair.affectedStudents.map((s) => (
              <li key={s.id} className="rounded-lg bg-slate-50 px-2.5 py-1.5">
                <span className="font-medium text-slate-800">{s.fullName}</span>
                {s.registrationNo ? (
                  <span className="ml-1.5 text-slate-400">{s.registrationNo}</span>
                ) : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </article>
  );
}

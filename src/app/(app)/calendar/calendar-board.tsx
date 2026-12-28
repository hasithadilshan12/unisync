"use client";

import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import listPlugin from "@fullcalendar/list";
import type { EventClickArg, EventInput } from "@fullcalendar/core";
import { formatColomboTime } from "@/lib/time";
import type { CalendarEvent } from "@/types/api";

function toFcEvent(ev: CalendarEvent): EventInput | null {
  const isDeadline = ev.schedulingKind === "DEADLINE";
  const start = isDeadline ? ev.dueAt : ev.startAt;
  if (!start) return null;
  const end = isDeadline ? undefined : (ev.endAt ?? undefined);

  const draft = ev.status === "DRAFT";
  const cancelled = ev.status === "CANCELLED";

  let backgroundColor = isDeadline ? "#e11d48" : "#4f46e5";
  let borderColor = isDeadline ? "#be123c" : "#4338ca";
  let textColor = "#ffffff";
  if (cancelled) {
    backgroundColor = "#f1f5f9";
    borderColor = "#cbd5e1";
    textColor = "#64748b";
  } else if (draft) {
    backgroundColor = isDeadline ? "#fef3c7" : "#e0e7ff";
    borderColor = isDeadline ? "#f59e0b" : "#6366f1";
    textColor = isDeadline ? "#92400e" : "#3730a3";
  }

  const prefix = `${ev.isRescheduled ? "↻ " : ""}${ev.courseCode} · `;
  const time = formatColomboTime(start);
  const title = isDeadline ? `${prefix}${ev.title} · due ${time}` : `${prefix}${ev.title}`;

  return {
    id: ev.id,
    title,
    start,
    end,
    backgroundColor,
    borderColor,
    textColor,
    classNames: [
      "unisync-fc-event",
      cancelled ? "unisync-fc-cancelled" : "",
      ev.isRescheduled ? "unisync-fc-rescheduled" : "",
    ].filter(Boolean),
    extendedProps: { kind: isDeadline ? "DEADLINE" : "SESSION" },
  };
}

export default function CalendarBoard({
  events,
  onEventClick,
  mobile,
}: {
  events: CalendarEvent[];
  onEventClick: (id: string) => void;
  mobile: boolean;
}) {
  const fcEvents = events.map(toFcEvent).filter((e): e is EventInput => e !== null);

  function handleEventClick(arg: EventClickArg) {
    arg.jsEvent.preventDefault();
    onEventClick(arg.event.id);
  }

  return (
    <div className="unisync-calendar">
      <FullCalendar
        plugins={[dayGridPlugin, timeGridPlugin, listPlugin]}
        initialView={mobile ? "listWeek" : "dayGridMonth"}
        headerToolbar={{
          left: "prev,next today",
          center: "title",
          right: mobile ? "dayGridMonth,listWeek" : "dayGridMonth,timeGridWeek,timeGridDay,listWeek",
        }}
        buttonText={{ today: "Today", month: "Month", week: "Week", day: "Day", list: "List" }}
        firstDay={1}
        height="auto"
        nowIndicator
        dayMaxEvents={3}
        allDaySlot={false}
        scrollTime="08:00:00"
        slotDuration="00:30:00"
        eventTimeFormat={{ hour: "2-digit", minute: "2-digit", hour12: false }}
        slotLabelFormat={{ hour: "2-digit", minute: "2-digit", hour12: false }}
        events={fcEvents}
        eventClick={handleEventClick}
        eventDisplay="block"
        noEventsText="No sessions or deadlines in this range"
        fixedWeekCount={false}
      />
    </div>
  );
}

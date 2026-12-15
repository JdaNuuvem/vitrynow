"use client";

import { useId, useState } from "react";
import { Icon } from "@/shared/icons/Icon";
import type { Notice } from "@/core/domain/notices";
import { activeStoreTimezone, formatInStoreTimezone } from "@/shared/format/storeTime";

function formatDate(iso: string): string {
  return formatInStoreTimezone(iso, activeStoreTimezone(), { day: "2-digit", month: "2-digit" });
}

type NoticesListProps = {
  notices: Notice[];
  onRead: (noticeId: string) => void;
};

export function NoticesList({ notices, onRead }: NoticesListProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const uid = useId();

  if (notices.length === 0) {
    return (
      <div className="help-notices__empty">
        <Icon name="bell" size={25} />
        <h3>Sem avisos recentes</h3>
        <p className="help-widget__muted">Os comunicados da Vitry aparecem aqui.</p>
      </div>
    );
  }

  function toggle(notice: Notice) {
    setExpandedId((current) => (current === notice.id ? null : notice.id));
    if (!notice.read && expandedId !== notice.id) onRead(notice.id);
  }

  return (
    <ul className="help-notices">
      {notices.map((notice) => {
        const expanded = expandedId === notice.id;
        return (
          <li key={notice.id} className={`help-notices__item${notice.read ? "" : " is-unread"}${expanded ? " is-expanded" : ""}`}>
            <button type="button" onClick={() => toggle(notice)} aria-expanded={expanded} aria-controls={expanded ? `${uid}-notice` : undefined}>
              <span className="help-notices__title">{!notice.read && <span className="sr-only">Não lido. </span>}{notice.title}</span>
              <span className="help-notices__date">{formatDate(notice.publishedAt)}</span>
              <Icon name="chevronDown" size={16} />
            </button>
            {expanded && (
              <div className="help-notices__body" id={`${uid}-notice`}>
                <p>{notice.body}</p>
                {notice.imageUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={notice.imageUrl} alt="" />
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

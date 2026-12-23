'use client';

import { ChevronDown, Sparkle } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/format';
import { HIGHLIGHT_GROUPS, HIGHLIGHTS } from '@/lib/highlights';
import type { PostContent } from '@/lib/types';
import { useToast } from './toast';

/** Lets the owner adjust which Instagram highlight groups a product belongs to. */
export function HighlightPicker({ postId, initial }: { postId: string; initial: string[] }) {
  const toast = useToast();
  const [ids, setIds] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(false);

  async function toggle(id: string) {
    const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
    setIds(next);
    setSaving(true);
    try {
      const { content } = await api<{ content: PostContent }>(`/api/posts/${postId}/content`, {
        method: 'PATCH',
        body: JSON.stringify({ highlights: next }),
      });
      setIds(content.highlights);
    } catch (err) {
      setIds(ids);
      toast((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-2.5 rounded-xl border border-line px-3.5 py-3">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-1.5 text-left text-sm font-medium">
        <Sparkle className="size-4 text-brand-600" /> Nhóm Tin nổi bật
        <span className="ml-auto text-xs font-normal text-ink-faint">{saving ? 'Đang lưu…' : `${ids.length} nhóm`}</span>
        <ChevronDown className={`size-4 text-ink-faint transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && HIGHLIGHT_GROUPS.map((g) => (
        <div key={g.id} className="flex flex-wrap items-center gap-1.5">
          <span className="w-full shrink-0 text-xs sm:w-20 text-ink-faint">{g.label}</span>
          {HIGHLIGHTS.filter((h) => h.group === g.id).map((h) => {
            const on = ids.includes(h.id);
            return (
              <button
                key={h.id}
                type="button"
                onClick={() => toggle(h.id)}
                className={`rounded-full px-3 py-2 text-xs md:px-2.5 md:py-1 font-medium transition ${
                  on ? 'bg-ink text-white' : 'bg-canvas text-ink-soft ring-1 ring-line hover:text-ink'
                }`}
              >
                {h.emoji} {h.label}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

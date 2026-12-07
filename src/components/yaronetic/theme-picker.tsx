import { useId, useState } from "react";
import { Check, Moon, Palette, Sun } from "lucide-react";
import { PAPERS, type PaperId } from "@/lib/ai/paper";
import type { ThemeMode } from "@/lib/ai/types";
import { useTx } from "@/lib/lang";

export function ThemePicker({ theme, paper, onSelect }: {
  theme: ThemeMode; paper: PaperId; onSelect: (mode: ThemeMode, paper: PaperId) => void;
}) {
  const tx = useTx();
  const titleId = useId();
  const [group, setGroup] = useState(theme);
  const names = {
    light: tx({ ru: "Светлые", en: "Light", kk: "Жарық" }),
    dark: tx({ ru: "Тёмные", en: "Dark", kk: "Қараңғы" }),
  };
  const title = tx({ ru: "Темы оформления", en: "Appearance themes", kk: "Көрініс тақырыптары" });
  return <section className="vv-account-settings-group p-3 sm:p-4" aria-labelledby={titleId}>
    <h3 id={titleId} className="flex items-center gap-2 text-sm font-semibold">
      <Palette className="size-[18px] text-accent" aria-hidden="true" />{title}
    </h3>
    <div className="my-3 flex gap-1 rounded-xl bg-subtle p-1" role="group" aria-label={tx({ ru: "Группа тем", en: "Theme group", kk: "Тақырыптар тобы" })}>
      {(["light", "dark"] as const).map(mode => {
        const Icon = mode === "light" ? Sun : Moon;
        return <button key={mode} type="button" aria-pressed={group === mode}
          className="vv-theme-group press flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg text-sm font-medium"
          onClick={() => setGroup(mode)}>
          <Icon className="size-4" aria-hidden="true" />{names[mode]}
        </button>;
      })}
    </div>
    <div className="vv-theme-palette" role="group" aria-label={names[group]}>
      {PAPERS.map(item => {
        const active = group === theme && paper === item.id;
        return <button key={group + item.id} type="button" className="vv-theme-card press"
          aria-pressed={active}
          onClick={() => onSelect(group, item.id)}>
          <span aria-hidden="true" className="paper-swatch vv-theme-preview"
            data-preview-mode={group} data-paper={item.id === "plain" ? undefined : item.id}>
            <span className="vv-theme-preview-window">
              <span className="vv-theme-preview-top"><i /><i /><i /></span>
              <span className="vv-theme-preview-reply"><i /><i /></span>
              <span className="vv-theme-preview-user"><i /></span>
            </span>
          </span>
          <span className="vv-theme-caption">
            {tx(item.label)}
            {active && <Check className="size-3.5 shrink-0 text-accent" aria-hidden="true" />}
          </span>
        </button>;
      })}
    </div>
    <p className="mt-2 text-xs text-muted">{tx({ ru: "Тема меняет интерфейс и фон чатов на этом устройстве.", en: "A theme changes the interface and chat backgrounds on this device.", kk: "Тақырып осы құрылғыдағы интерфейс пен чат фонын өзгертеді." })}</p>
  </section>;
}

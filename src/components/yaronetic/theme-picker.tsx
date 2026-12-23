import { useId } from "react";
import { Check, Moon, Palette, Smartphone, Sun } from "lucide-react";
import { PAPERS, type PaperId } from "@/lib/ai/paper";
import type { ThemeMode } from "@/lib/ai/types";
import type { ThemeChoice } from "@/lib/appearance";
import { useTx } from "@/lib/lang";

export function ThemePicker({ theme, following, paper, onSelect }: {
  theme: ThemeMode; following: boolean; paper: PaperId; onSelect: (choice: ThemeChoice, paper: PaperId) => void;
}) {
  const tx = useTx();
  const titleId = useId();
  const choice: ThemeChoice = following ? "system" : theme;
  const names = {
    system: tx({ ru: "Как на устройстве", en: "Device", kk: "Құрылғыдағыдай" }),
    light: tx({ ru: "Светлая", en: "Light", kk: "Жарық" }),
    dark: tx({ ru: "Тёмная", en: "Dark", kk: "Қараңғы" }),
  };
  const title = tx({ ru: "Темы оформления", en: "Appearance themes", kk: "Көрініс тақырыптары" });
  return <section className="vv-account-settings-group p-3 sm:p-4" aria-labelledby={titleId}>
    <h3 id={titleId} className="flex items-center gap-2 text-sm font-semibold">
      <Palette className="size-[18px] text-accent" aria-hidden="true" />{title}
    </h3>
    <div className="my-3 flex gap-1 rounded-xl bg-subtle p-1" role="group" aria-label={tx({ ru: "Режим", en: "Mode", kk: "Режим" })}>
      {(["system", "light", "dark"] as const).map(mode => {
        const Icon = mode === "system" ? Smartphone : mode === "light" ? Sun : Moon;
        return <button key={mode} type="button" aria-pressed={choice === mode}
          className="vv-theme-group press flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-center text-xs font-medium leading-tight"
          onClick={() => onSelect(mode, paper)}>
          <Icon className="size-4" aria-hidden="true" />{names[mode]}
        </button>;
      })}
    </div>
    <div className="vv-theme-palette" role="group" aria-label={title}>
      {PAPERS.map(item => {
        const active = paper === item.id;
        return <button key={item.id} type="button" className="vv-theme-card press"
          aria-pressed={active}
          onClick={() => onSelect(choice, item.id)}>
          <span aria-hidden="true" className="paper-swatch vv-theme-preview"
            data-preview-mode={theme} data-paper={item.id === "plain" ? undefined : item.id}>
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
    <p className="mt-2 text-xs text-muted">{tx({ ru: "Тема красит фон, сообщения, голосовые, кнопки и уведомления на этом устройстве.", en: "A theme colours the background, messages, voice notes, buttons and notifications on this device.", kk: "Тақырып осы құрылғыдағы фонды, хабарламаларды, дауыстық жазбаларды, батырмалар мен хабарландыруларды бояйды." })}</p>
  </section>;
}

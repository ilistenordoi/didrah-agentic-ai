import { useId } from "react";
import type { Domain, DomainId } from "@/lib/didrah/types";
import type { DidrahAdapter } from "./data/adapter";
import { Card, Label } from "./ui";

export function DomainPicker({ domains, suggestion, selected, onSelect, disabled }: {
  domains: Domain[];
  suggestion: ReturnType<DidrahAdapter["suggestDomain"]>;
  selected: DomainId | null;
  onSelect: (id: DomainId) => void;
  disabled?: boolean;
}) {
  const name = useId();
  const choices = [...domains].sort((a, b) => Number(b.availability === "live") - Number(a.availability === "live"));
  return <Card className="p-4">
    <div aria-live="polite">
      {suggestion?.kind === "single" ? <>
        <Label>پیشنهاد حوزه</Label>
        <p>حوزه پیشنهادی: <b>{domains.find(domain => domain.id === suggestion.domainId)?.name}</b> · {suggestion.reason}</p>
      </> : suggestion?.kind === "ambiguous" ?
        <p>این پرسش به چند حوزه مربوط است. حوزه را خودتان انتخاب کنید.</p> :
        <p>حوزه‌ای پیشنهاد نشد؛ خودتان انتخاب کنید</p>}
    </div>
    <fieldset className="mt-3 flex flex-wrap gap-2" disabled={disabled}>
      <legend className="sr-only">حوزه راهبردی</legend>
      {choices.map(domain => {
        const reason = suggestion?.kind === "ambiguous"
          ? suggestion.options.find(option => option.domainId === domain.id)?.reason : undefined;
        return <label key={domain.id} className="flex items-center gap-2 rounded-control border border-line-2 p-2 text-label has-checked:bg-ai-soft">
          <input type="radio" name={name} checked={selected === domain.id} onChange={() => onSelect(domain.id)} />
          <span>{domain.name}{domain.availability !== "live" && " · پیش‌نمایش"}
            {reason && <span className="block text-muted">{reason}</span>}</span>
        </label>;
      })}
    </fieldset>
  </Card>;
}

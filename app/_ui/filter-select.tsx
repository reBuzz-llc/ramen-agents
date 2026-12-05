// FilterSelect: a labelled filter dropdown with an "Any" first option; the border turns accent while a value is chosen.
import { Field } from "@/app/ui";
import { control } from "@/lib/ui-classes";

type Props = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: [value: string, label: string][];
};

export function FilterSelect({ label, value, onChange, options }: Props) {
  return (
    <Field label={label} className="min-w-0">
      <select value={value} onChange={(e) => onChange(e.target.value)} className={`${control} ${value ? "border-accent" : ""}`}>
        <option value="">Any</option>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </Field>
  );
}

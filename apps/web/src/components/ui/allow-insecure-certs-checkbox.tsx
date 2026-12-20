export function AllowInsecureCertsCheckbox({
  checked,
  onChange,
  id,
  label = 'Allow insecure certificates',
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  id?: string;
  label?: string;
}) {
  return (
    <label
      htmlFor={id}
      className="m-0! flex! cursor-pointer items-center! gap-2.5! text-xs text-[var(--text)]"
    >
      <input
        id={id}
        type="checkbox"
        className="m-0! size-4! shrink-0!"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

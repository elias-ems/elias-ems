export function SaveButton({
  saving,
  hidden,
  className,
  label = "Save",
}: {
  saving: boolean;
  hidden?: boolean;
  className?: string;
  label?: string;
}) {
  return (
    <button
      type="submit"
      className={className}
      hidden={hidden}
      disabled={saving}
    >
      {saving ? "Saving…" : label}
    </button>
  );
}

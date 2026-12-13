import { type ReactNode, useId } from "react";

export default function TitledCard({
  id,
  title,
  className,
  headingId,
  actions,
  bodyId,
  collapsed,
  children,
}: {
  id?: string;
  title: string;
  className?: string;
  headingId?: string;
  actions?: ReactNode;
  bodyId?: string;
  collapsed?: boolean;
  children: ReactNode;
}) {
  const generatedId = useId();
  const heading = headingId ?? generatedId;
  return (
    <section
      className={className}
      id={id}
      tabIndex={id ? -1 : undefined}
      aria-labelledby={heading}
    >
      <div className="card-header">
        <h2 id={heading}>{title}</h2>
        {actions}
      </div>
      <div id={bodyId} data-card-body hidden={collapsed} className="card">
        {children}
      </div>
    </section>
  );
}

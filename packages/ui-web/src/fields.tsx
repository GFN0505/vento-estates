import { type ComponentProps, type ReactNode, useId } from "react";

type Common = {
  label: string;
  hint?: ReactNode;
  error?: string | undefined;
  /** Receives the new text, not the event. */
  onValue: (value: string) => void;
};

function Wrapper({
  id,
  label,
  hint,
  error,
  children,
}: Pick<Common, "label" | "hint" | "error"> & { id: string; children: ReactNode }) {
  return (
    <div className={error ? "field has-error" : "field"}>
      <label htmlFor={id}>{label}</label>
      {hint && (
        <p className="hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
      {children}
      {error && (
        <p className="field-error" id={`${id}-error`} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

const describe = (id: string, hint: ReactNode, error: string | undefined) => ({
  id,
  "aria-invalid": error ? true : undefined,
  "aria-describedby":
    [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined,
});

export function Field({
  label,
  hint,
  error,
  onValue,
  ...rest
}: Common & Omit<ComponentProps<"input">, "onChange" | "id" | "className">) {
  const id = useId();
  return (
    <Wrapper id={id} label={label} hint={hint} error={error}>
      <input
        type="text"
        {...rest}
        {...describe(id, hint, error)}
        onChange={(event) => onValue(event.target.value)}
      />
    </Wrapper>
  );
}

export function PhoneField(props: ComponentProps<typeof Field>) {
  return <Field type="tel" inputMode="tel" autoComplete="off" {...props} />;
}

export function DateField(props: ComponentProps<typeof Field>) {
  return <Field {...props} type="date" />;
}

/** A list to pick from. Nothing is chosen at first, so nobody saves a wrong one by accident. */
export function Select({
  label,
  hint,
  error,
  onValue,
  options,
  placeholder,
  ...rest
}: Common &
  Omit<ComponentProps<"select">, "onChange" | "id" | "className" | "children"> & {
    options: readonly string[];
    placeholder: string;
  }) {
  const id = useId();
  return (
    <Wrapper id={id} label={label} hint={hint} error={error}>
      <select
        {...rest}
        {...describe(id, hint, error)}
        onChange={(event) => onValue(event.target.value)}
      >
        <option value="">{placeholder}</option>
        {options.map((option) => (
          <option key={option}>{option}</option>
        ))}
      </select>
    </Wrapper>
  );
}

export function TextArea({
  label,
  hint,
  error,
  onValue,
  ...rest
}: Common & Omit<ComponentProps<"textarea">, "onChange" | "id" | "className">) {
  const id = useId();
  return (
    <Wrapper id={id} label={label} hint={hint} error={error}>
      <textarea
        rows={8}
        {...rest}
        {...describe(id, hint, error)}
        onChange={(event) => onValue(event.target.value)}
      />
    </Wrapper>
  );
}

export function RadioGroup<Value extends string>({
  legend,
  hint,
  options,
  value,
  onValue,
  error,
}: {
  legend: string;
  hint?: ReactNode;
  options: readonly {
    value: Value;
    label: string;
    hint?: string | undefined;
    disabled?: boolean;
  }[];
  value: Value | undefined;
  onValue: (value: Value) => void;
  error?: string | undefined;
}) {
  const id = useId();
  return (
    <fieldset
      className={error ? "field radios has-error" : "field radios"}
      aria-describedby={describe(id, hint, error)["aria-describedby"]}
    >
      <legend>{legend}</legend>
      {hint && (
        <p className="hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
      {options.map((option) => (
        <label key={option.value} className="radio">
          <input
            type="radio"
            name={id}
            checked={option.value === value}
            disabled={option.disabled}
            onChange={() => onValue(option.value)}
          />
          <span>
            <span className="radio-label">{option.label}</span>
            {option.hint && <span className="hint">{option.hint}</span>}
          </span>
        </label>
      ))}
      {error && (
        <p className="field-error" id={`${id}-error`} role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}

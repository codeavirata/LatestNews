import type { ComponentProps, ReactNode } from "react";
import { Button } from "@astryxdesign/core/Button";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";

/* Forms are plain HTML posts: the browser holds what is typed, so these fields only set the starting value. */
/* `required` and the other native checks go straight to the input, so the browser enforces them without any script. */
type Native = { required?: boolean; minLength?: number; maxLength?: number; pattern?: string; min?: number; max?: number; lang?: string; type?: ComponentProps<typeof TextInput>["type"] | "number" };
type FieldProps = Omit<ComponentProps<typeof TextInput>, "value" | "description" | "htmlName" | "type"> & Native & { name: string; value?: string | number | null; hint?: string };
export const Field = ({ name, value, hint, id, type, ...rest }: FieldProps) => <TextInput type={type as "text"} id={id ?? `f-${name}`} htmlName={name} value={String(value ?? "")} description={hint} width="100%" size="lg" {...rest} />;

type AreaProps = Omit<ComponentProps<typeof TextArea>, "value" | "htmlName"> & { required?: boolean } & { name: string; value?: string | null };
export const Area = ({ name, value, id, ...rest }: AreaProps) => <TextArea id={id ?? `f-${name}`} htmlName={name} value={value ?? ""} width="100%" {...rest} />;

export const Pick = ({ label, name, value, options, id, lang, required }: { label: string; name?: string; value?: string | number | null; options: [string | number, string][]; id?: string; lang?: string; required?: boolean }) => {
  const key = id ?? `f-${name}`;
  return <div className="pick"><label htmlFor={key}>{label}</label><select id={key} name={name} defaultValue={value ?? ""} lang={lang} required={required}>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></div>;
};
export const Check = ({ name, value = "1", on, required, children, id }: { name?: string; value?: string; on?: boolean; required?: boolean; children: ReactNode; id?: string }) => (
  <label className="check"><input type="checkbox" id={id} name={name} value={value} defaultChecked={on} required={required} /><span>{children}</span></label>
);
/** Hidden from people. Only automated form fillers complete it. */
export const Trap = () => <input className="hp" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" />;
export const Submit = ({ label, ...rest }: ComponentProps<typeof Button>) => <Button type="submit" variant="primary" size="lg" label={label} {...rest} />;

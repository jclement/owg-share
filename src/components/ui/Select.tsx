import { type SelectHTMLAttributes, forwardRef } from "react";
import { ChevronDown } from "lucide-react";
import { FieldLabel, FieldError, fieldControl } from "./Field";

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  options: Array<{ value: string; label: string }>;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  ({ label, error, options, className = "", id, ...props }, ref) => {
    const selectId = id || label?.toLowerCase().replace(/\s+/g, "-");

    return (
      <div>
        {label && <FieldLabel htmlFor={selectId}>{label}</FieldLabel>}
        <div className="relative">
          <select
            ref={ref}
            id={selectId}
            className={`${fieldControl} appearance-none pr-9 cursor-pointer ${error ? "border-danger" : ""} ${className}`}
            {...props}
          >
            {options.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <ChevronDown size={15} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
        </div>
        <FieldError>{error}</FieldError>
      </div>
    );
  }
);

Select.displayName = "Select";

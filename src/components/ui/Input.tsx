import { type InputHTMLAttributes, type ReactNode, forwardRef } from "react";
import { FieldLabel, FieldError, fieldControl } from "./Field";

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: ReactNode;
  error?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ label, hint, error, className = "", id, ...props }, ref) => {
    const inputId = id || label?.toLowerCase().replace(/\s+/g, "-");

    return (
      <div>
        {label && <FieldLabel htmlFor={inputId} hint={hint}>{label}</FieldLabel>}
        <input
          ref={ref}
          id={inputId}
          className={`${fieldControl} ${error ? "border-danger" : ""} ${className}`}
          {...props}
        />
        <FieldError>{error}</FieldError>
      </div>
    );
  }
);

Input.displayName = "Input";

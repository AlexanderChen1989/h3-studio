import { Corners } from "./Dialog";

/** The design's solid primary action (btn-primary + blueprint corner marks). */
export function PrimaryButton({ children, className = "", ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button className={`btn btn-primary blueprint ${className}`} {...rest}>
      {children}
      <Corners />
    </button>
  );
}

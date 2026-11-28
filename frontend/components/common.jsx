import { useId, useState } from "react";
import { AlertCircle, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export function PageHeader({ title, actions, children }) {
  return (
    <header className="page-heading">
      <div className="min-w-0">
        <h1>{title}</h1>
        {children}
      </div>
      {actions && <div className="actions">{actions}</div>}
    </header>
  );
}

export function Panel({ title, actions, children, className = "" }) {
  return (
    <Card className={`panel ${className}`}>
      {(title || actions) && (
        <div className="panel-heading">
          <h2>{title}</h2>
          {actions}
        </div>
      )}
      {children}
    </Card>
  );
}

export function Empty({ icon: Icon, children }) {
  return (
    <div className="empty-state">
      {Icon && (
        <span>
          <Icon />
        </span>
      )}
      <p>{children}</p>
    </div>
  );
}

export function DataState({ data, error, reload, children }) {
  if (error)
    return (
      <div role="alert" className="data-state">
        <AlertCircle size={18} />
        {error}
        <Button variant="outline" size="sm" onClick={reload}>
          重试
        </Button>
      </div>
    );
  if (!data)
    return (
      <div role="status" className="data-state">
        <LoaderCircle className="animate-spin" size={18} />
        加载中
      </div>
    );
  return children;
}

export function Field({ label, children, hint }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function Choice({
  label,
  options,
  placeholder,
  className = "",
  ...props
}) {
  return (
    <Select {...props}>
      <SelectTrigger aria-label={label} className={`choice ${className}`}>
        <SelectValue placeholder={placeholder || label} />
      </SelectTrigger>
      <SelectContent>
        {options.map(({ value, label }) => (
          <SelectItem key={value} value={value}>
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function workspaceChoices(workspaces) {
  return workspaces.map(({ id, name }) => ({ value: id, label: name }));
}

export function FormDialog({
  title,
  onClose,
  onSubmit,
  submitLabel = "保存",
  destructive,
  children,
  wide,
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const errorId = useId();
  async function submit(event) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    try {
      await onSubmit(data);
      onClose();
    } catch (error) {
      setError(error.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent
        className={`form-dialog ${wide ? "dialog-wide" : ""}`}
        aria-describedby={error ? errorId : undefined}
        showCloseButton={!pending}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <form className="dialog-form" onSubmit={submit}>
          {children}
          {error && (
            <p className="form-error" id={errorId} role="alert">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={onClose}
            >
              取消
            </Button>
            <Button
              type="submit"
              variant={destructive ? "destructive" : "default"}
              disabled={pending}
            >
              {pending && <LoaderCircle className="animate-spin" />}
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

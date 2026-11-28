import { useEffect, useState } from "react";

export async function api(path, method = "GET", value, signal) {
  const binary = value instanceof Blob;
  const response = await fetch(`/api${path}`, {
    method,
    signal,
    headers:
      value === undefined
        ? undefined
        : { "Content-Type": binary ? "application/zip" : "application/json" },
    body:
      value === undefined ? undefined : binary ? value : JSON.stringify(value),
  });
  if (response.status === 401 && path !== "/session") {
    window.dispatchEvent(new Event("deck:unauthorized"));
  }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

export function useData(paths) {
  const [result, setResult] = useState({ data: null, error: "" });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    Promise.all(
      paths.map((path) => api(path, "GET", undefined, controller.signal)),
    )
      .then((data) => {
        if (!controller.signal.aborted) setResult({ data, error: "" });
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setResult({ data: null, error: error.message });
      });
    return () => controller.abort();
  }, [paths, version]);
  return { ...result, reload: () => setVersion((value) => value + 1) };
}

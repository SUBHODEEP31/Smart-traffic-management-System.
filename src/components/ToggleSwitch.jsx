import React from 'react';

export default function ToggleSwitch({ label, checked, onChange, accent = 'green' }) {
  const color = accent === 'red' ? 'bg-red-500' : accent === 'yellow' ? 'bg-amber-500' : 'bg-emerald-500';

  return (
    <label className="flex items-center justify-between gap-2 text-sm">
      <span>{label}</span>
      <button
        onClick={() => onChange(!checked)}
        type="button"
        className={`relative inline-flex h-6 w-12 items-center rounded-full border border-white/20 px-1 ${checked ? 'bg-white/25' : 'bg-white/10'}`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${checked ? 'translate-x-6' : 'translate-x-0'}`}
        />
      </button>
    </label>
  );
}

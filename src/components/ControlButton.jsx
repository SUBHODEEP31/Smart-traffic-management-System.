import React from 'react';

export default function ControlButton({ onClick, disabled, active, accent = 'teal', children }) {
  const accentClasses = {
    teal: 'text-teal-300 border-teal-400 hover:ring-teal-300',
    red: 'text-rose-300 border-rose-400 hover:ring-rose-300',
    yellow: 'text-amber-300 border-amber-400 hover:ring-amber-300',
  };

  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`rounded-xl border px-4 py-2 text-sm font-semibold transition focus:outline-none focus:ring-2 focus:ring-opacity-70 ${accentClasses[accent]} ${
        active ? 'bg-white/15' : 'bg-black/40'
      } ${disabled ? 'opacity-40 cursor-not-allowed' : 'hover:bg-white/20'} ${accentClasses[accent]}`}
    >
      {children}
    </button>
  );
}

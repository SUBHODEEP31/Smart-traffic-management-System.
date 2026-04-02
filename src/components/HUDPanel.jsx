import React from 'react';

export default function HUDPanel({ title, subtitle, children, className = '' }) {
  return (
    <section
      className={`backdrop-blur-md bg-black/45 border border-white/20 rounded-2xl shadow-2xl text-white p-4 ${className}`}
    >
      {(title || subtitle) && (
        <div className="mb-3">
          {title && <p className="text-sm uppercase tracking-wider text-teal-300 font-bold">{title}</p>}
          {subtitle && <p className="text-xs text-gray-300">{subtitle}</p>}
        </div>
      )}
      {children}
    </section>
  );
}

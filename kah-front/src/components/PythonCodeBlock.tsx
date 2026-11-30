'use client';

import React, { useMemo } from 'react';
import Prism from 'prismjs';
import 'prismjs/components/prism-python';

interface PythonCodeBlockProps {
  code: string;
}

export function PythonCodeBlock({ code }: PythonCodeBlockProps) {
  const highlightedHtml = useMemo(() => {
    const grammar = Prism.languages.python;
    if (!grammar) {
      return code
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
    }
    return Prism.highlight(code.trim(), grammar, 'python');
  }, [code]);

  return (
    <div className="ignis-code w-full min-w-0 max-w-full overflow-hidden rounded-xl border border-white/10 bg-[#0A0C10]">
      <div className="flex items-center justify-between border-b border-white/[0.07] bg-[#12151E] px-3 py-1.5">
        <div className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-rose-500/75" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#FFB800]/75" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#00E676]/75" />
        </div>
        <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-400">
          Python · Streamlit
        </span>
      </div>
      <pre className="max-h-40 w-full overflow-x-auto overflow-y-auto px-3 py-2.5 font-mono text-xs leading-relaxed text-slate-100 sm:max-h-56 sm:px-3.5 sm:text-[13px]">
        <code dangerouslySetInnerHTML={{ __html: highlightedHtml }} />
      </pre>
    </div>
  );
}

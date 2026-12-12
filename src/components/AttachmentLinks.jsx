import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { loadAttachments } from '../core/attachments.js';
import { businessCopy } from '../core/businessCopy.js';

/** One download button per original file, labelled with its own file name. Renders nothing when none is stored. */
export default function AttachmentLinks({ sourceDocKey, lang = 'en' }) {
  const [files, setFiles] = useState([]), [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    setFiles([]);
    setError(false);
    const load = () => loadAttachments(sourceDocKey)
      .then(rows => { if (active) setFiles(rows); })
      .catch(() => { if (active) setError(true); });
    load();
    globalThis.addEventListener?.('formmitra:attachments', load);
    return () => { active = false; globalThis.removeEventListener?.('formmitra:attachments', load); };
  }, [sourceDocKey]);
  const download = file => {
    const url = URL.createObjectURL(new Blob([file.bytes], { type: file.type }));
    const anchor = document.createElement('a');
    anchor.href = url; anchor.download = file.name; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };
  if (error) return <p role="alert" className="text-xs font-semibold text-[#92400E]">{businessCopy('Original files could not be loaded', lang)}</p>;
  if (!files.length) return null;
  return <div className="flex flex-wrap gap-1.5 min-w-0" data-testid="attachments">
    {files.map((file, index) => <button key={index} type="button" onClick={() => download(file)}
      className="max-w-full inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[#CBD5E1] bg-white text-[11px] font-bold text-[#334155] cursor-pointer">
      <Download className="w-3.5 h-3.5 shrink-0" /><span className="truncate max-w-[180px]">{file.name}</span>
    </button>)}
  </div>;
}

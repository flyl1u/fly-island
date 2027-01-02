const art = {
  rect: <rect x="4" y="5" width="16" height="14" rx="1" />,
  ellipse: <ellipse cx="12" cy="12" rx="8" ry="7" />,
  arrow: <path d="M5 19 19 5m-7 0h7v7" />,
  pen: <path d="m4 20 1-5L16 4a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L9 19l-5 1Zm10-14 4 4" />,
  number: <><circle cx="12" cy="12" r="8.5" /><path d="m10 10 2-2v8m-2 0h4" /></>,
  mosaic: <><rect x="4" y="4" width="16" height="16" rx="1.5" /><path fill="currentColor" stroke="none" d="M7 7h2.5v2.5H7zm5 0h2.5v2.5H12zm-2.5 2.5H12V12H9.5zm5 0H17V12h-2.5zM7 12h2.5v2.5H7zm5 0h2.5v2.5H12zm-2.5 2.5H12V17H9.5zm5 0H17V17h-2.5z" /></>,
  text: <><rect x="4" y="4" width="16" height="16" rx="1.5" /><path d="M8.5 8.5h7M12 8.5v7.5" /></>,
  translate: <><path d="M9 9V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-4m-3-6 3-4 3 6m-4.4-2h3.4" /><rect x="3" y="9" width="12" height="12" rx="2" /><path d="m8 11 .8 1.3M5.5 13h7m-1.5 0c-.5 3-2.3 4.5-5 6M7 14.5c1 2 3 3.6 5 4.5" /></>,
  recognize: <path d="M8 4H4v4m12-4h4v4m0 8v4h-4M4 16v4h4m0-4 4-8 4 8m-6.8-2.5h5.6" />,
  scroll: <><path d="M4 6V4h16v2M4 18v2h16v-2M12 7v10M9.5 9.5 12 7l2.5 2.5m-5 5L12 17l2.5-2.5" /><path d="M4 8v8m16-8v8" strokeDasharray="1.4 2.4" /></>,
  recording: <><rect x="3.5" y="5" width="17" height="14" rx="2" /><circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none" /></>,
  undo: <path d="M9 4 4 9l5 5M4 9h10a5.5 5.5 0 0 1 0 11h-3" />,
  save: <path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4" />,
  pin: <path d="m14 3 7 7-3 1-3 3v4l-9-9h4l3-3 1-3ZM10.5 13.5 4 20" />,
  cancel: <path d="m6 6 12 12M18 6 6 18" />,
  done: <path d="m4 12 5 5L20 6" />,
  edit: <path d="M11 5H5v14h14v-6M9 15l1-4 7-7 3 3-7 7-4 1Zm6-9 3 3" />,
  shelf: <><rect x="3.5" y="4" width="17" height="6" rx="1.5" /><path d="M5 10v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8M10 14h4" /></>,
  copy: <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 5a1 1 0 0 0-1-1H6a2 2 0 0 0-2 2v9a1 1 0 0 0 1 1" /></>,
};

export type ToolbarIconName = keyof typeof art;

export function ToolbarIcon({ name }: { name: ToolbarIconName }) {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{art[name]}</svg>;
}

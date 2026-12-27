/** Iconițele interfeței: linii de 1.75 pe o grilă de 24, rotunjite. */
import type { ReactNode, SVGProps } from "react";

function I({ children, ...p }: SVGProps<SVGSVGElement> & { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.75"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
      {children}
    </svg>
  );
}

export const Icon = {
  select: <I><path d="M5 3l14 8-6 2-3 6z" /></I>,
  text: <I><path d="M5 6V4h14v2M12 4v16M9 20h6" /></I>,
  pen: <I><path d="M4 20l4-1 11-11-3-3L5 16z" /><path d="M14 6l3 3" /></I>,
  marker: <I><path d="M9 15l-4 4h5l2-2" /><path d="M9 15l7-7 3 3-7 7z" /><path d="M14 6l2-2 4 4-2 2" /></I>,
  rect: <I><rect x="4" y="5" width="16" height="14" rx="2" /></I>,
  ellipse: <I><ellipse cx="12" cy="12" rx="8.5" ry="6.5" /></I>,
  line: <I><path d="M5 19L19 5" /></I>,
  arrow: <I><path d="M5 19L19 5M10 5h9v9" /></I>,
  image: <I><rect x="3.5" y="5" width="17" height="14" rx="2" /><circle cx="9" cy="10" r="1.6" /><path d="M20.5 16l-5-5-8 8" /></I>,
  copy: <I><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></I>,
  front: <I><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M4 16V6a2 2 0 0 1 2-2h10" strokeDasharray="2 2.5" /></I>,
  back: <I><rect x="4" y="4" width="12" height="12" rx="2" /><path d="M20 8v10a2 2 0 0 1-2 2H8" strokeDasharray="2 2.5" /></I>,
  more: <I><circle cx="5" cy="12" r="1.2" /><circle cx="12" cy="12" r="1.2" /><circle cx="19" cy="12" r="1.2" /></I>,
  grip: <I><path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" strokeWidth="2.6" /></I>,
  // a seal with a ribbon: the certificate signature
  seal: <I><circle cx="12" cy="9.5" r="5.5" /><path d="M12 7v5M9.5 9.5h5" /><path d="M8.5 14l-1.5 6 5-2.5 5 2.5-1.5-6" /></I>,
  signature: <I><path d="M3 17c3 0 4-9 6-9s-1 9 2 9 3-4 5-4 1 4 3 4h2" /><path d="M3 21h18" /></I>,
  whiteout: <I><rect x="4" y="7" width="16" height="10" rx="1.5" /><path d="M7 7v10M4 12h3" /></I>,
  eraser: <I><path d="M16 4l5 5-10 10H6l-3-3z" /><path d="M10 10l5 5M14 19h7" /></I>,
  remove: <I><rect x="4" y="4" width="16" height="16" rx="2" strokeDasharray="3 2.5" /><path d="M9.5 9.5l5 5M14.5 9.5l-5 5" /></I>,
  edittext: <I><path d="M4 7V5h10v2M9 5v12M7 17h4" /><path d="M14 19l1.5-.4 5-5-1.1-1.1-5 5z" /></I>,
  undo: <I><path d="M9 14L4 9l5-5" /><path d="M4 9h10a6 6 0 010 12h-3" /></I>,
  redo: <I><path d="M15 14l5-5-5-5" /><path d="M20 9H10a6 6 0 000 12h3" /></I>,
  download: <I><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></I>,
  plus: <I><path d="M12 5v14M5 12h14" /></I>,
  minus: <I><path d="M5 12h14" /></I>,
  trash: <I><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></I>,
  rotate: <I><path d="M20 11a8 8 0 10-2.3 5.7" /><path d="M20 4v7h-7" /></I>,
  heart: <I><path d="M12 20s-7.5-4.6-7.5-10A4.5 4.5 0 0112 7a4.5 4.5 0 017.5 3c0 5.4-7.5 10-7.5 10z" /></I>,
  file: <I><path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z" /><path d="M14 3v5h5" /></I>,
  merge: <I><path d="M8 3H6a2 2 0 00-2 2v10a2 2 0 002 2h2" /><rect x="10" y="7" width="10" height="14" rx="2" /><path d="M15 11v6M12 14h6" /></I>,
  bold: <I strokeWidth="2.2"><path d="M7 5h6a3.5 3.5 0 010 7H7zM7 12h7a3.5 3.5 0 010 7H7z" /></I>,
  close: <I><path d="M6 6l12 12M18 6L6 18" /></I>,
  lock: <I><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 018 0v3" /></I>,
  fit: <I><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></I>,
  check: <I strokeWidth="2.2"><path d="M5.5 12.5l4 4 9-9" /></I>,
  fill: <I><path d="M5 12l7-7 7 7-7 7z" fill="currentColor" fillOpacity=".25" /></I>,
  table: <I><rect x="3.5" y="5" width="17" height="14" rx="1.5" /><path d="M3.5 10h17M3.5 14.5h17M9.5 5v14M15 5v14" /></I>,
  note: <I><path d="M5 4h14a1.5 1.5 0 0 1 1.5 1.5v10A1.5 1.5 0 0 1 19 17h-7l-5 4v-4H5a1.5 1.5 0 0 1-1.5-1.5v-10A1.5 1.5 0 0 1 5 4z" /><path d="M8 9h8M8 12.5h5" /></I>,
  camera: <I><path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.5-2h6l1.5 2h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z" /><circle cx="12" cy="13" r="3.4" /></I>,
  search: <I><circle cx="10.5" cy="10.5" r="6" /><path d="M15 15l5 5" /></I>,
  numbers: <I><path d="M9 4L7 20M17 4l-2 16M4.5 9h15M3.5 15h15" /></I>,
  sun: <I><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" /></I>,
  moon: <I><path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z" /></I>,
  auto: <I><circle cx="12" cy="12" r="8" /><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" fillOpacity=".55" /></I>,
  gear: <I><circle cx="12" cy="12" r="3" /><path d="M12 2.8l1.6 2.3 2.7-.7.7 2.7 2.3 1.6-1.2 2.5 1.2 2.5-2.3 1.6-.7 2.7-2.7-.7L12 21.2l-1.6-2.3-2.7.7-.7-2.7-2.3-1.6L5.9 12.8 4.7 10.3 7 8.7l.7-2.7 2.7.7z" /></I>,
  crop: <I><path d="M6 2.5V18h15.5" /><path d="M2.5 6H18v15.5" /></I>,
  rotateLeft: <I><path d="M4 11a8 8 0 1 1 2.3 5.7" /><path d="M4 4v7h7" /></I>,
  up: <I><path d="M6 15l6-6 6 6" /></I>,
  down: <I><path d="M6 9l6 6 6-6" /></I>,
  scan: <I><path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16" /><path d="M4 12h16" /></I>,
  form: <I><rect x="4" y="3.5" width="16" height="17" rx="1.5" /><path d="M7.5 8h4M7.5 12h9M7.5 16h9" /><rect x="14" y="6.5" width="3" height="3" rx=".6" /></I>,
  rowAdd: <I><rect x="3.5" y="4" width="17" height="10" rx="1.5" /><path d="M3.5 9h17M12 17v4M10 19h4" /></I>,
  rowDel: <I><rect x="3.5" y="4" width="17" height="10" rx="1.5" /><path d="M3.5 9h17M10 19h4" /></I>,
  colAdd: <I><rect x="4" y="3.5" width="10" height="17" rx="1.5" /><path d="M9 3.5v17M17 12h4M19 10v4" /></I>,
  colDel: <I><rect x="4" y="3.5" width="10" height="17" rx="1.5" /><path d="M9 3.5v17M17 12h4" /></I>,
  header: <I><rect x="3.5" y="5" width="17" height="14" rx="1.5" /><path d="M3.5 10h17" /><path d="M3.5 5h17v5h-17z" fill="currentColor" fillOpacity=".3" /></I>,
  library: <I><path d="M5 4h3v16H5zM10 4h3v16h-3z" /><path d="M15.2 4.6l2.9-.8 3.9 15.5-2.9.7z" /></I>,
};

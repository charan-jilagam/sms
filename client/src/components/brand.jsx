import { Printer } from 'lucide-react';
import { Button, Modal } from './ui.jsx';

/** School letterhead: logo, name, address and (when the record belongs to one) the branch. Shown on every printout. */
export function BrandHead({ brand, title, sub, align = 'center' }) {
  if (!brand) return null;
  const line = [brand.address, brand.phone, brand.email].filter(Boolean).join('  ·  ');
  return (
    <header className={`letterhead ${align}`}>
      {brand.logo_url && <img src={brand.logo_url} alt="" className="letterhead-logo" />}
      <div className="letterhead-text">
        <h2>{brand.name}{brand.branch && !brand.branch.is_main ? <span className="letterhead-branch"> · {brand.branch.name}</span> : null}</h2>
        {brand.tagline && <div className="small muted">{brand.tagline}</div>}
        {line && <div className="small muted">{line}</div>}
        {brand.registration_no && <div className="small muted">Reg. no. {brand.registration_no}</div>}
      </div>
      {title && <div className="letterhead-title"><b>{title}</b>{sub && <div className="small muted">{sub}</div>}</div>}
    </header>
  );
}

/** A modal that prints only its sheet (see .print-area in styles.css). */
export function PrintModal({ title, onClose, children, extra, size = 'wide' }) {
  return (
    <Modal title={title} size={size} onClose={onClose} footer={<>{extra}<Button onClick={onClose}>Close</Button><Button variant="primary" icon={Printer} onClick={() => window.print()}>Print</Button></>}>
      <div className="print-area sheet">{children}</div>
    </Modal>
  );
}

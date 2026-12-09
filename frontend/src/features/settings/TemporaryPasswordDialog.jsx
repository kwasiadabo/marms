/**
 * Shows a temporary password once, after an account is created or its password is reset.
 *
 * @author Kwasi Adabo Boakye
 */

import { useState } from 'react';
import { toast } from 'sonner';
import { Copy, Check, KeyRound } from 'lucide-react';
import { Dialog, Button, Alert } from '../../components/ui/index.js';

/**
 * The temporary password for an account, with a copy button. MARMS keeps only its hash, so this is the only time it
 * can be seen: the administrator passes it on in person, and the person must choose their own password when they
 * first sign in with it.
 *
 * @param {object} props
 * @param {{ fullName: string, email: string, password: string }|null} props.value The account and its password;
 *   null hides the dialog.
 * @param {() => void} props.onClose Called when the administrator has finished.
 * @returns {JSX.Element}
 */
export function TemporaryPasswordDialog({ value, onClose }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value.password);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Could not copy. Select the password and copy it by hand.');
    }
  };
  return (
    <Dialog
      open={Boolean(value)}
      onClose={onClose}
      title="Temporary password"
      description={value && `${value.fullName} · ${value.email}`}
      footer={<Button onClick={onClose}>Done</Button>}
    >
      {value && (
        <div className="space-y-4">
          <div className="flex items-center gap-3 rounded-md border border-line bg-canvas px-4 py-3">
            <KeyRound className="size-5 shrink-0 text-brand-700" aria-hidden />
            <code className="flex-1 select-all font-mono text-xl font-semibold tracking-wider text-ink">
              {value.password}
            </code>
            <Button size="sm" variant="secondary" onClick={copy} aria-label="Copy the temporary password">
              {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
              {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
          <Alert tone="warning" title="Shown only once">
            Give this password to the person directly, not by email or a group chat. They sign in with their email
            address and this password, and must then choose their own. If it is lost, use Reset password on their
            account to issue a new one.
          </Alert>
        </div>
      )}
    </Dialog>
  );
}

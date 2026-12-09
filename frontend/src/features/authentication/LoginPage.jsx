/**
 * Sign-in page for staff and registered library members.
 *
 * @author Kwasi Adabo Boakye
 */

import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { forwardRef, useState } from 'react';
import { Mail, Lock } from 'lucide-react';
import { api, errorMessage } from '../../lib/api.js';
import { useAuth, isStaff } from '../../store/auth.js';
import { useInstitution } from '../../store/institution.js';
import { Button, Field, Input, Alert } from '../../components/ui/index.js';
import { AuthShell } from './AuthShell.jsx';

/**
 * A field input with a small icon at its start, as on the sign-in design. Field passes its id and error state through.
 */
const IconInput = forwardRef(function IconInput({ icon: Icon, ...props }, ref) {
  return (
    <div className="auth-icon-input relative">
      <Icon className="pointer-events-none absolute top-1/2 left-0 size-4 -translate-y-1/2 text-white/60" aria-hidden />
      <Input ref={ref} {...props} />
    </div>
  );
});

const schema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(1, 'Enter your password'),
});

/**
 * Renders the sign-in form with links to registration and the public catalogue. Forgotten passwords are reset by an
 * administrator, who issues a temporary password.
 *
 * @returns {JSX.Element}
 */
export default function LoginPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const setUser = useAuth((s) => s.setUser);
  const idleMinutes = useInstitution((s) => s.idleTimeoutMinutes);
  const [error, setError] = useState(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(schema) });

  /**
   * Signs in and goes to the page the user came from (only paths within the application are accepted, to prevent
   * open redirects), otherwise to the staff dashboard or the member's requests page.
   *
   * @param {object} values Validated form values.
   * @returns {Promise<void>}
   */
  const onSubmit = async (values) => {
    setError(null);
    try {
      const res = await api.post('/auth/login', values);
      const user = res.data.data.user;
      setUser(user);
      const next = params.get('next');
      // fromLogin lets the permission guard send the user to their home page instead if their role cannot open
      // the page they are being returned to (for example after someone else signed out of it on this computer).
      navigate(next?.startsWith('/') && !next.startsWith('//') ? next : isStaff(user) ? '/staff' : '/my', {
        replace: true,
        state: { fromLogin: true },
      });
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  return (
    <AuthShell
      title="Sign in to MARMS"
      subtitle="Archive staff and registered searchers"
      footer={
        <>
          New to the archive?{' '}
          <Link to="/register" className="font-semibold hover:underline">
            Create an account
          </Link>
          <br />
          <Link to="/" className="font-semibold hover:underline">
            Browse the finding aids
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6" noValidate>
        {!error && params.get('reason') === 'idle' && (
          <Alert tone="info">
            You were signed out after {idleMinutes} minutes without activity. Sign in again to continue.
          </Alert>
        )}
        {error && <Alert tone="danger">{error}</Alert>}
        <Field label="Email" error={errors.email?.message}>
          <IconInput icon={Mail} type="email" autoComplete="username" autoFocus {...register('email')} />
        </Field>
        <Field label="Password" error={errors.password?.message}>
          <IconInput icon={Lock} type="password" autoComplete="current-password" {...register('password')} />
        </Field>
        <Button
          type="submit"
          className="h-11 w-full !bg-accent-400 font-semibold tracking-wide !text-night uppercase hover:!bg-accent-300"
          loading={isSubmitting}
        >
          Sign in
        </Button>
        <p className="text-center text-sm text-white/70">Forgotten your password? Ask an administrator to reset it.</p>
      </form>
    </AuthShell>
  );
}

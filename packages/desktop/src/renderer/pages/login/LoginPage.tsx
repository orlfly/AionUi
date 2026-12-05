import loginLogo from '@renderer/assets/logos/brand/app.png';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { Alert, Button, Checkbox, Input, Modal, Select } from '@arco-design/web-react';
import { changeLanguage } from '@/renderer/services/i18n';
import { ipcBridge } from '@/common';
import type { KaneoServiceStatus } from '@/common/types/kaneoService';
import AppLoader from '@renderer/components/layout/AppLoader';
import { useAuth } from '@renderer/hooks/context/AuthContext';
import { DEFAULT_BASE_URL, fetchKaneoInstance, loginKaneo, registerKaneo } from '@renderer/services/kaneo/kaneoAuth';
import './LoginPage.css';

const REMEMBER_ME_KEY = 'rememberMe';
const REMEMBERED_USERNAME_KEY = 'rememberedUsername';
const BASE_URL_KEY = 'kaneo.login.baseUrl';

type MessageState = {
  type: 'error' | 'success';
  text: string;
};

const supportedLanguages = [
  { code: 'zh-CN', label: '简体中文' },
  { code: 'zh-TW', label: '繁體中文' },
  { code: 'ja-JP', label: '日本語' },
  { code: 'ko-KR', label: '한국어' },
  { code: 'tr-TR', label: 'Türkçe' },
  { code: 'uk-UA', label: 'Українська' },
  { code: 'pt-BR', label: 'Português (BR)' },
  { code: 'de-DE', label: 'Deutsch' },
  { code: 'es-ES', label: 'Español' },
  { code: 'fa-IR', label: 'فارسی' },
  { code: 'en-US', label: 'English' },
];

const isElectron = () =>
  typeof window !== 'undefined' && Boolean((window as Window & { electronAPI?: unknown }).electronAPI);

const serviceStateColor: Record<KaneoServiceStatus['state'], string> = {
  running: '#16a34a',
  stopped: '#94a3b8',
  starting: '#d97706',
  stopping: '#d97706',
  failed: '#dc2626',
};

const resolvePostLoginPath = (state: unknown): string => {
  const from = (state as { from?: { pathname?: string; search?: string } } | null)?.from;
  return from?.pathname && from.pathname !== '/login' ? `${from.pathname}${from.search ?? ''}` : '/guid';
};

const UserIcon = () => (
  <svg viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2' aria-hidden='true'>
    <path d='M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2' />
    <circle cx='12' cy='7' r='4' />
  </svg>
);
const LockIcon = () => (
  <svg viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2' aria-hidden='true'>
    <rect x='3' y='11' width='18' height='11' rx='2' ry='2' />
    <path d='M7 11V7a5 5 0 0 1 10 0v4' />
  </svg>
);
const LinkIcon = () => (
  <svg viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2' aria-hidden='true'>
    <path d='M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71' />
    <path d='M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71' />
  </svg>
);

const LoginPage: React.FC = () => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { status, refresh } = useAuth();

  const [baseUrl, setBaseUrl] = useState(() => {
    try {
      return localStorage.getItem(BASE_URL_KEY) || DEFAULT_BASE_URL;
    } catch {
      return DEFAULT_BASE_URL;
    }
  });
  const [identifier, setIdentifier] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [message, setMessage] = useState<MessageState | null>(null);
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [service, setService] = useState<KaneoServiceStatus | null>(null);
  const [serviceAvailable, setServiceAvailable] = useState(false);
  const [serviceBusy, setServiceBusy] = useState(false);
  const messageTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    document.body.classList.add('login-page-active');
    return () => {
      document.body.classList.remove('login-page-active');
      if (messageTimer.current) window.clearTimeout(messageTimer.current);
    };
  }, []);

  useEffect(() => {
    document.documentElement.lang = i18n.language;
  }, [i18n.language]);

  useEffect(() => {
    const remembered = localStorage.getItem(REMEMBER_ME_KEY) === 'true';
    if (remembered) {
      setIdentifier(localStorage.getItem(REMEMBERED_USERNAME_KEY) ?? '');
      setRememberMe(true);
    }
  }, []);

  useEffect(() => {
    if (status !== 'authenticated') return;
    void navigate(resolvePostLoginPath(location.state), { replace: true });
  }, [location.state, navigate, status]);

  const probeInstance = useCallback(
    async (candidate = baseUrl) => {
      try {
        const next = await fetchKaneoInstance(candidate);
        if (next.reachable && !next.hasUsers) setMode('register');
      } catch {
        // Unreachable is already reflected by the service status row.
      }
    },
    [baseUrl]
  );

  const refreshService = useCallback(async () => {
    if (!isElectron()) {
      setServiceAvailable(false);
      return;
    }
    try {
      const next = await ipcBridge.kaneoService.status.invoke();
      setService(next);
      setServiceAvailable(true);
    } catch {
      setServiceAvailable(false);
    }
  }, []);

  useEffect(() => {
    void refreshService();
    void probeInstance();
    const timer = window.setInterval(() => {
      void refreshService();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [probeInstance, refreshService]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void probeInstance(baseUrl);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [baseUrl, probeInstance]);

  useEffect(() => {
    if (!service || (service.state !== 'starting' && service.state !== 'stopping')) return;
    const timer = window.setTimeout(() => {
      void refreshService();
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [service, refreshService]);

  const showMessage = useCallback((next: MessageState) => {
    setMessage(next);
    if (messageTimer.current) window.clearTimeout(messageTimer.current);
    messageTimer.current = window.setTimeout(() => setMessage(null), 6000);
  }, []);

  const startService = useCallback(async () => {
    if (!serviceAvailable) return;
    setServiceBusy(true);
    setMessage(null);
    try {
      const next = await ipcBridge.kaneoService.start.invoke();
      setService(next);
      if (next.baseUrl) setBaseUrl(next.baseUrl);
      await probeInstance(next.baseUrl || baseUrl);
    } catch (cause) {
      showMessage({ type: 'error', text: cause instanceof Error ? cause.message : String(cause) });
    } finally {
      setServiceBusy(false);
    }
  }, [baseUrl, probeInstance, serviceAvailable, showMessage]);

  const stopService = useCallback(async () => {
    if (!serviceAvailable) return;
    setServiceBusy(true);
    try {
      const next = await ipcBridge.kaneoService.stop.invoke();
      setService(next);
      await probeInstance(next.baseUrl || baseUrl);
    } catch (cause) {
      showMessage({ type: 'error', text: cause instanceof Error ? cause.message : String(cause) });
    } finally {
      setServiceBusy(false);
    }
  }, [baseUrl, probeInstance, serviceAvailable, showMessage]);

  const resetService = useCallback(() => {
    if (!serviceAvailable || !service?.packaged) return;
    Modal.confirm({
      title: t('login.localService.resetTitle'),
      content: t('login.localService.resetContent'),
      okButtonProps: { status: 'danger' },
      okText: t('login.localService.reset'),
      cancelText: t('common.cancel'),
      onOk: async () => {
        setServiceBusy(true);
        setMessage(null);
        try {
          const next = await ipcBridge.kaneoService.reset.invoke();
          setService(next);
          if (next.baseUrl) setBaseUrl(next.baseUrl);
          await probeInstance(next.baseUrl || baseUrl);
          showMessage({ type: 'success', text: t('login.localService.resetDone') });
        } catch (cause) {
          showMessage({ type: 'error', text: cause instanceof Error ? cause.message : String(cause) });
        } finally {
          setServiceBusy(false);
        }
      },
    });
  }, [baseUrl, probeInstance, service?.packaged, serviceAvailable, showMessage, t]);

  const submit = useCallback(async () => {
    setMessage(null);
    if (!baseUrl.trim()) {
      showMessage({ type: 'error', text: t('login.errors.empty') });
      return;
    }
    if (mode === 'register') {
      if (!username.trim() || !email.trim() || !password) {
        showMessage({ type: 'error', text: t('common.kaneoLogin.required') });
        return;
      }
      if (password !== confirmPassword) {
        showMessage({ type: 'error', text: t('common.kaneoLogin.passwordMismatch') });
        return;
      }
    } else if (!identifier.trim() || !password) {
      showMessage({ type: 'error', text: t('login.errors.empty') });
      return;
    }

    setLoading(true);
    try {
      if (mode === 'register') {
        await registerKaneo({ baseUrl, username: username.trim(), email: email.trim(), password });
      } else {
        await loginKaneo({ baseUrl, identifier: identifier.trim(), password });
      }
      try {
        localStorage.setItem(BASE_URL_KEY, baseUrl.trim());
        if (rememberMe) {
          localStorage.setItem(REMEMBER_ME_KEY, 'true');
          localStorage.setItem(REMEMBERED_USERNAME_KEY, identifier.trim());
        } else {
          localStorage.removeItem(REMEMBER_ME_KEY);
          localStorage.removeItem(REMEMBERED_USERNAME_KEY);
        }
      } catch {
        // Non-fatal: remember-me and last-address are conveniences.
      }
      showMessage({ type: 'success', text: t('login.success') });
      await refresh();
    } catch (cause) {
      showMessage({ type: 'error', text: cause instanceof Error ? cause.message : t('login.errors.unknown') });
    } finally {
      setLoading(false);
    }
  }, [
    baseUrl,
    confirmPassword,
    email,
    identifier,
    location.state,
    mode,
    navigate,
    password,
    refresh,
    rememberMe,
    showMessage,
    t,
    username,
  ]);

  const serviceLabel = useMemo(() => {
    if (!service) return t('login.localService.stopped');
    return t(`login.localService.${service.state}`);
  }, [service, t]);

  const languageOptions = useMemo(
    () => supportedLanguages.map((language) => ({ label: language.label, value: language.code })),
    []
  );

  if (status === 'checking') return <AppLoader />;

  return (
    <div className='login-page'>
      <div className='login-page__background' aria-hidden='true'>
        <div className='login-page__background-circle login-page__background-circle--lg' />
        <div className='login-page__background-circle login-page__background-circle--md' />
        <div className='login-page__background-circle login-page__background-circle--sm' />
      </div>

      <div className='login-page__card login-page__card--wide'>
        <aside className='login-page__brand'>
          <div className='login-page__brand-main'>
            <div className='login-page__logo'>
              <img src={loginLogo} alt={t('login.brand')} />
            </div>
            <h1 className='login-page__title'>{t('login.brand')}</h1>
            <p className='login-page__subtitle'>{t('login.subtitle')}</p>
          </div>
          <div className='login-page__footer'>
            <div className='login-page__footer-content'>
              <span>{t('login.footerPrimary')}</span>
              <span className='login-page__footer-divider'>•</span>
              <span>{t('login.footerSecondary')}</span>
            </div>
          </div>
        </aside>

        <section className='login-page__panel'>
          <div className='login-page__panel-top'>
            <Select
              className='login-page__lang-select'
              value={i18n.language}
              options={languageOptions}
              onChange={(value) => void changeLanguage(String(value))}
            />
            {isElectron() && (
              <Button
                className='login-page__close'
                type='text'
                shape='circle'
                aria-label={t('common.close')}
                title={t('common.close')}
                onClick={() => void ipcBridge.windowControls.close.invoke()}
              >
                ×
              </Button>
            )}
          </div>

          <div className='login-page__panel-body'>
            <form
              className='login-page__form'
              onSubmit={(event) => {
                event.preventDefault();
                void submit();
              }}
            >
              <div className='login-page__service login-page__service--compact'>
                <span
                  className='login-page__service-dot'
                  style={{ background: service ? serviceStateColor[service.state] : '#94a3b8' }}
                />
                <span className='login-page__service-title'>{t('login.localService.title')}</span>
                <span className='login-page__service-state'>{serviceLabel}</span>
                {serviceAvailable && service?.state === 'running' ? (
                  <Button size='mini' status='warning' loading={serviceBusy} onClick={() => void stopService()}>
                    {t('login.localService.stop')}
                  </Button>
                ) : serviceAvailable ? (
                  <Button
                    size='mini'
                    type='primary'
                    loading={serviceBusy || service?.state === 'starting'}
                    onClick={() => void startService()}
                  >
                    {t('login.localService.start')}
                  </Button>
                ) : null}
                {serviceAvailable && service?.packaged && (
                  <Button size='mini' status='danger' loading={serviceBusy} onClick={resetService}>
                    {t('login.localService.reset')}
                  </Button>
                )}
                {service?.lastError && <div className='login-page__service-error'>{service.lastError}</div>}
              </div>

              <div className='login-page__form-item'>
                <label className='login-page__label' htmlFor='kaneo-api-url'>
                  {t('common.kaneoLogin.apiAddress')}
                </label>
                <Input
                  id='kaneo-api-url'
                  className='login-page__input'
                  prefix={
                    <span className='login-page__input-icon'>
                      <LinkIcon />
                    </span>
                  }
                  value={baseUrl}
                  onChange={setBaseUrl}
                  placeholder={DEFAULT_BASE_URL}
                />
              </div>

              {mode === 'login' ? (
                <div className='login-page__form-item'>
                  <label className='login-page__label' htmlFor='identifier'>
                    {t('common.kaneoLogin.username')}
                  </label>
                  <Input
                    id='identifier'
                    className='login-page__input'
                    prefix={
                      <span className='login-page__input-icon'>
                        <UserIcon />
                      </span>
                    }
                    value={identifier}
                    onChange={setIdentifier}
                    autoComplete='username'
                    placeholder={t('common.kaneoLogin.username')}
                  />
                </div>
              ) : (
                <>
                  <div className='login-page__form-item'>
                    <label className='login-page__label' htmlFor='username'>
                      {t('common.kaneoLogin.username')}
                    </label>
                    <Input
                      id='username'
                      className='login-page__input'
                      prefix={
                        <span className='login-page__input-icon'>
                          <UserIcon />
                        </span>
                      }
                      value={username}
                      onChange={setUsername}
                      autoComplete='username'
                    />
                  </div>
                  <div className='login-page__form-item'>
                    <label className='login-page__label' htmlFor='email'>
                      {t('common.kaneoLogin.email')}
                    </label>
                    <Input
                      id='email'
                      className='login-page__input'
                      value={email}
                      onChange={setEmail}
                      autoComplete='email'
                    />
                  </div>
                </>
              )}

              <div className='login-page__form-item'>
                <label className='login-page__label' htmlFor='password'>
                  {t('common.kaneoLogin.password')}
                </label>
                <Input.Password
                  id='password'
                  className='login-page__input'
                  prefix={
                    <span className='login-page__input-icon'>
                      <LockIcon />
                    </span>
                  }
                  value={password}
                  onChange={setPassword}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  placeholder={t('common.kaneoLogin.password')}
                />
              </div>

              {mode === 'register' && (
                <div className='login-page__form-item'>
                  <label className='login-page__label' htmlFor='confirm-password'>
                    {t('common.kaneoLogin.confirmPassword')}
                  </label>
                  <Input.Password
                    id='confirm-password'
                    className='login-page__input'
                    prefix={
                      <span className='login-page__input-icon'>
                        <LockIcon />
                      </span>
                    }
                    value={confirmPassword}
                    onChange={setConfirmPassword}
                    autoComplete='new-password'
                  />
                </div>
              )}

              {mode === 'login' && (
                <div className='login-page__checkbox'>
                  <Checkbox checked={rememberMe} onChange={setRememberMe}>
                    {t('login.rememberMe')}
                  </Checkbox>
                </div>
              )}

              <Button className='login-page__submit' type='primary' htmlType='submit' loading={loading}>
                {loading
                  ? t('login.submitting')
                  : mode === 'login'
                    ? t('login.submit')
                    : t('common.kaneoLogin.register')}
              </Button>

              <div className='login-page__mode-switch'>
                {mode === 'login' ? (
                  <Button type='text' size='small' onClick={() => setMode('register')}>
                    {t('common.kaneoLogin.register')}
                  </Button>
                ) : (
                  <Button type='text' size='small' onClick={() => setMode('login')}>
                    {t('common.kaneoLogin.backToSignIn')}
                  </Button>
                )}
              </div>

              {message && (
                <Alert
                  className='login-page__message'
                  type={message.type === 'error' ? 'error' : 'success'}
                  content={message.text}
                  showIcon
                  closable
                  onClose={() => setMessage(null)}
                />
              )}
            </form>
          </div>
        </section>
      </div>
    </div>
  );
};

export default LoginPage;

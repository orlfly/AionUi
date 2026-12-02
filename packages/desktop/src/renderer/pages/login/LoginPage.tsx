import React, { useEffect, useState } from 'react';
import { Alert, Button, Card, Form, Input, Space, Typography } from '@arco-design/web-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@renderer/hooks/context/AuthContext';
import {
  DEFAULT_BASE_URL,
  fetchKaneoInstance,
  loginKaneo,
  registerKaneo,
  type KaneoInstanceStatus,
} from '@renderer/services/kaneo/kaneoAuth';

const FormItem = Form.Item;

/**
 * Startup gate. AionUi has no local accounts any more: every session starts
 * with a Kaneo sign-in, and the API address is a first-class field so the same
 * client can use a bundled local server or a remote one.
 */
const LoginPage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { refresh } = useAuth();
  const [form] = Form.useForm();
  const [baseUrl, setBaseUrl] = useState(DEFAULT_BASE_URL);
  const [status, setStatus] = useState<KaneoInstanceStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<'login' | 'register'>('login');

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setChecking(true);
      void fetchKaneoInstance(baseUrl)
        .then((next) => {
          if (cancelled) return;
          setStatus(next);
          if (next.reachable && !next.hasUsers) {
            setMode('register');
          } else {
            setMode('login');
          }
        })
        .catch(() => {
          if (!cancelled) setStatus({ reachable: false, hasUsers: true, baseUrl });
        })
        .finally(() => {
          if (!cancelled) setChecking(false);
        });
    }, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [baseUrl]);

  const submit = async () => {
    setError(null);
    try {
      const values = await form.validate();
      setSubmitting(true);
      if (mode === 'register') {
        if (values.password !== values.confirmPassword) {
          setError(t('common.kaneoLogin.passwordMismatch'));
          return;
        }
        await registerKaneo({
          baseUrl,
          username: values.username,
          email: values.email,
          password: values.password,
        });
      } else {
        await loginKaneo({
          baseUrl,
          identifier: values.identifier,
          password: values.password,
        });
      }
      await refresh();
      navigate('/guid', { replace: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className='min-h-screen w-full flex items-center justify-center bg-[var(--color-bg-1)] px-16px py-32px'>
      <Card className='w-full max-w-440px' bordered={false}>
        <Space direction='vertical' size={20} className='w-full'>
          <div>
            <Typography.Title heading={3} className='!mb-4px'>
              {t('common.kaneoLogin.title')}
            </Typography.Title>
            <Typography.Text type='secondary'>{t('common.kaneoLogin.subtitle')}</Typography.Text>
          </div>

          {status && !status.reachable && (
            <Alert type='warning' content={t('common.kaneoLogin.unreachable')} showIcon />
          )}
          {status?.reachable && !status.hasUsers && (
            <Alert type='info' content={t('common.kaneoLogin.registerHint')} showIcon />
          )}
          {error && <Alert type='error' content={error} showIcon closable onClose={() => setError(null)} />}

          <Form form={form} layout='vertical' onSubmit={submit}>
            <FormItem label={t('common.kaneoLogin.apiAddress')}>
              <Input
                value={baseUrl}
                onChange={setBaseUrl}
                placeholder={DEFAULT_BASE_URL}
                suffix={checking ? <Typography.Text type='secondary'>…</Typography.Text> : null}
              />
            </FormItem>

            {mode === 'login' ? (
              <>
                <FormItem
                  label={t('common.kaneoLogin.username')}
                  field='identifier'
                  rules={[{ required: true, message: t('common.kaneoLogin.required') }]}
                >
                  <Input autoComplete='username' placeholder='admin' />
                </FormItem>
              </>
            ) : (
              <>
                <FormItem
                  label={t('common.kaneoLogin.username')}
                  field='username'
                  rules={[{ required: true, message: t('common.kaneoLogin.required') }]}
                >
                  <Input autoComplete='username' />
                </FormItem>
                <FormItem
                  label={t('common.kaneoLogin.email')}
                  field='email'
                  rules={[
                    { required: true, message: t('common.kaneoLogin.required') },
                    { type: 'email', message: t('common.kaneoLogin.invalidEmail') },
                  ]}
                >
                  <Input autoComplete='email' />
                </FormItem>
              </>
            )}

            <FormItem
              label={t('common.kaneoLogin.password')}
              field='password'
              rules={[{ required: true, message: t('common.kaneoLogin.required') }]}
            >
              <Input.Password autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
            </FormItem>

            {mode === 'register' && (
              <FormItem
                label={t('common.kaneoLogin.confirmPassword')}
                field='confirmPassword'
                rules={[{ required: true, message: t('common.kaneoLogin.required') }]}
              >
                <Input.Password autoComplete='new-password' />
              </FormItem>
            )}

            <Button type='primary' long loading={submitting} onClick={submit}>
              {mode === 'login' ? t('common.kaneoLogin.signIn') : t('common.kaneoLogin.register')}
            </Button>
          </Form>

          {status?.reachable && status.hasUsers && mode === 'register' && (
            <Button type='text' onClick={() => setMode('login')}>
              {t('common.kaneoLogin.backToSignIn')}
            </Button>
          )}
        </Space>
      </Card>
    </div>
  );
};

export default LoginPage;

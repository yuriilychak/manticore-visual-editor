import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';

import { Box, CssBaseline, ThemeProvider } from '@mui/material';

import { AppContainer } from './components';
import { SplashScreen } from './components/app-container/renderer/splash-screen';
import { initializeI18n } from './localization';
import i18n from './localization/i18n';
import { THEME } from './theme';

function AppBoot(): React.JSX.Element {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void initializeI18n()
      .then(() => { if (!cancelled) setStatus('ready'); })
      .catch(() => { if (!cancelled) setStatus('error'); });
    return () => { cancelled = true; };
  }, [attempt]);

  const retry = () => {
    setStatus('loading');
    setAttempt((value) => value + 1);
  };

  return (
    <ThemeProvider theme={THEME}>
      <CssBaseline />
      {status === 'ready' ? (
        <I18nextProvider i18n={i18n}>
          <AppContainer />
        </I18nextProvider>
      ) : (
        <Box display="flex" flexDirection="column" minHeight="100vh">
          <SplashScreen hasError={status === 'error'} onRetry={retry} />
        </Box>
      )}
    </ThemeProvider>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppBoot />
  </StrictMode>
);

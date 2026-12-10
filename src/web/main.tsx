import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import '../../design/tokens/tokens.css';
import './styles.css';
import './cliente.css';

createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
if ('serviceWorker' in navigator && import.meta.env.PROD) void navigator.serviceWorker.register('/sw.js');

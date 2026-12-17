import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import ClientQuestionnaire from './pages/ClientQuestionnaire.jsx';
import OwnerQuestionnaire from './pages/OwnerQuestionnaire.jsx';
import ClientWorkspace from './pages/ClientWorkspace.jsx';
import PairDevice from './pages/PairDevice.jsx';
import { ErrorBoundary } from './components/ErrorBoundary.jsx';
import './index.css';

// Private token pages: /q/<token>, /owner/<token>, /workspace/<token>, /pair(/<code>). Everything else is the app.
const route = window.location.pathname.match(/^\/(q|owner|workspace|pair)(?:\/([^/]*))?\/?$/);
const safeDecode = (s) => {
  try {
    return decodeURIComponent(s || '');
  } catch {
    return '';
  }
};

let page = <App />;
if (route?.[1] === 'q') page = <ClientQuestionnaire token={safeDecode(route[2])} />;
if (route?.[1] === 'owner') page = <OwnerQuestionnaire token={safeDecode(route[2])} />;
if (route?.[1] === 'workspace') page = <ClientWorkspace token={safeDecode(route[2])} />;
if (route?.[1] === 'pair') page = <PairDevice initialCode={safeDecode(route[2])} />;

// A rendering error shows a recovery message with "Reload", never a white screen.
ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>{page}</ErrorBoundary>
  </React.StrictMode>
);

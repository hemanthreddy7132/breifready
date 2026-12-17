import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import ClientQuestionnaire from './pages/ClientQuestionnaire.jsx';
import OwnerQuestionnaire from './pages/OwnerQuestionnaire.jsx';
import { ErrorBoundary } from './components/ErrorBoundary.jsx';
import './index.css';

// Private token pages: /q/<token> (client) and /owner/<token> (owner). Everything else is the app.
const route = window.location.pathname.match(/^\/(q|owner)\/([^/]*)\/?$/);
const safeDecode = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return '';
  }
};

let page = <App />;
if (route?.[1] === 'q') page = <ClientQuestionnaire token={safeDecode(route[2])} />;
if (route?.[1] === 'owner') page = <OwnerQuestionnaire token={safeDecode(route[2])} />;

// A rendering error shows a recovery message with "Reload", never a white screen.
ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>{page}</ErrorBoundary>
  </React.StrictMode>
);

import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, Outlet } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';

// Pages placeholders (to be created)
import Login from './pages/Login';
import Register from './pages/Register';
import Waitlist from './pages/Waitlist';
import Dashboard from './pages/Dashboard';
import Templates from './pages/Templates';
import AppLayout from './components/AppLayout';

// Protected Route Component
const ProtectedRoute = ({ children }) => {
  const { session, userProfile, loading } = useAuth();

  if (loading) {
    return (
      <div className="app-container" style={{ justifyContent: 'center', alignItems: 'center' }}>
        <div className="loader"></div>
      </div>
    );
  }

  if (!session) {
    return <Navigate to="/login" replace />;
  }

  if (userProfile?.status === 'pending') {
    return <Navigate to="/waitlist" replace />;
  }

  if (userProfile?.status === 'rejected') {
    return (
      <div className="app-container" style={{ justifyContent: 'center', alignItems: 'center', textAlign: 'center' }}>
        <div>
          <h2 style={{ color: 'var(--danger)', marginBottom: '1rem' }}>Access Denied</h2>
          <p>Your account application has been rejected by an administrator.</p>
        </div>
      </div>
    );
  }

  return children;
};

// Admin Route Component
const AdminRoute = ({ children }) => {
  const { session, userProfile, loading } = useAuth();

  if (loading) return null;

  if (!session || userProfile?.role !== 'admin') {
    return <Navigate to="/" replace />;
  }

  return children;
};

function App() {
  return (
    <AuthProvider>
      <Router>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/waitlist" element={<Waitlist />} />

          <Route path="/" element={
            <ProtectedRoute>
              <AppLayout>
                <Outlet />
              </AppLayout>
            </ProtectedRoute>
          }>
            <Route index element={<Dashboard />} />
            <Route path="templates" element={<Templates />} />
          </Route>

          {/* Default redirect */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Router>
    </AuthProvider>
  );
}

export default App;

import React from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { LogOut, FileText, User } from 'lucide-react';
import logo from '../assets/logo.png';

const AppLayout = ({ children }) => {
    const { userProfile, logout } = useAuth();
    const navigate = useNavigate();

    const handleLogout = async () => {
        await logout();
        navigate('/login');
    };

    return (
        <div className="app-container">
            {/* Vercel-Style Sidebar Minimaliste */}
            <aside className="app-sidebar">
                <div className="logo-container" style={{ marginBottom: '2rem', display: 'flex', justifyContent: 'center' }}>
                    <img src={logo} alt="ZATEX Logo" style={{ height: '32px' }} />
                </div>

                <nav className="sidebar-nav" style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '1rem', width: '100%', alignItems: 'center' }}>
                    <div className="sidebar-link" title="Dashboard principal" style={{ width: '40px', height: '40px', justifyContent: 'center', padding: 0, cursor: 'pointer' }} onClick={() => navigate('/')}>
                        <FileText size={20} />
                    </div>
                    <div className="sidebar-link" title="Gérer les Templates" style={{ width: '40px', height: '40px', justifyContent: 'center', padding: 0, cursor: 'pointer' }} onClick={() => navigate('/templates')}>
                        <span style={{ fontSize: '20px' }}>📄</span>
                    </div>
                </nav>

                <div className="sidebar-footer" style={{ display: 'flex', flexDirection: 'column', gap: '1rem', alignItems: 'center', borderTop: '1px solid var(--border-color)', paddingTop: '1rem', width: '100%' }}>
                    <div style={{ width: '36px', height: '36px', borderRadius: '50%', backgroundColor: 'var(--bg-panel)', border: '1px solid var(--border-color)', display: 'flex', alignItems: 'center', justifyContent: 'center' }} title={userProfile?.full_name || 'Profil'}>
                        <User size={18} color="var(--text-secondary)" />
                    </div>

                    <button className="btn btn-secondary" onClick={handleLogout} style={{ border: 'none', padding: '10px' }} title="Déconnexion">
                        <LogOut size={20} color="var(--text-secondary)" />
                    </button>
                </div>
            </aside>

            {/* Main Application Container */}
            <main className="main-content">
                {children || <Outlet />}
            </main>
        </div>
    );
};

export default AppLayout;

import React from 'react';
import { useAuth } from '../context/AuthContext';
import { Link, Navigate } from 'react-router-dom';
import { Clock, LogOut } from 'lucide-react';
import logo from '../assets/logo.png';

const Waitlist = () => {
    const { userProfile, session, logout } = useAuth();

    if (!session) {
        return <Navigate to="/login" replace />;
    }

    // Si l'utilisateur est déjà vérifié, le rediriger vers le dashboard
    if (userProfile?.status === 'approved') {
        return <Navigate to="/" replace />;
    }

    return (
        <div className="app-container animate-fade-in" style={{ justifyContent: 'center', alignItems: 'center' }}>
            <div className="glass-panel" style={{ width: '100%', maxWidth: '450px', padding: '3rem 2rem', textAlign: 'center' }}>
                <img src={logo} alt="ZATEX Logo" style={{ height: '48px', marginBottom: '1.5rem' }} />

                <div style={{
                    width: '64px', height: '64px', borderRadius: '50%', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-color)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.5rem'
                }}>
                    <Clock size={32} color="var(--text-primary)" />
                </div>

                <h2 style={{ fontSize: '1.5rem', fontWeight: 'bold', marginBottom: '1rem', fontFamily: 'Outfit, sans-serif' }}>Account Pending</h2>

                <p style={{ color: 'var(--text-secondary)', marginBottom: '1.5rem', lineHeight: '1.6' }}>
                    Merci de votre inscription, <strong>{userProfile?.full_name}</strong>. M. l'Administrateur doit vérifier votre identité ({userProfile?.university}) avant que vous puissiez accéder à la plateforme.
                </p>

                <p style={{ color: 'var(--text-secondary)', marginBottom: '2.5rem', fontSize: '0.875rem' }}>
                    Vous recevrez probablement une confirmation très bientôt. Gardez un œil sur ce statut !
                </p>

                <div style={{ display: 'flex', justifyContent: 'center', gap: '1rem' }}>
                    <button onClick={logout} className="btn btn-secondary">
                        <LogOut size={16} /> Se déconnecter
                    </button>
                    <button onClick={() => window.location.reload()} className="btn btn-primary">
                        Rafraîchir
                    </button>
                </div>
            </div>
        </div>
    );
};

export default Waitlist;

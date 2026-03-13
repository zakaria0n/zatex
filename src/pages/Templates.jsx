import React, { useState, useEffect, useRef } from 'react';
import Editor from '@monaco-editor/react';
import { Send, Save, Bot, User, FileText, ChevronLeft, Play, RefreshCw, Download } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';

const Templates = () => {
    const { session } = useAuth();
    const navigate = useNavigate();

    const [templateName, setTemplateName] = useState('Nouveau Template');
    const [latexCode, setLatexCode] = useState(`\\documentclass{article}
\\usepackage[utf8]{inputenc}

% Ajoutez vos styles et réglages ici

\\begin{document}
% Le contenu généré par l'IA viendra ci-dessous
\\end{document}
`);
    const [isSaving, setIsSaving] = useState(false);

    // Compilation State
    const [pdfUrl, setPdfUrl] = useState(null);
    const [isCompiling, setIsCompiling] = useState(false);
    const [compileError, setCompileError] = useState(false);
    const [compileTimeout, setCompileTimeout] = useState(null);

    // Chat State
    const [messages, setMessages] = useState([
        { role: 'assistant', content: "Je suis le générateur de templates. Décrivez-moi la structure du document que vous souhaitez créer (ex: 'Rapport avec un grand logo, une introduction et une conclusion')." }
    ]);
    const [currentPrompt, setCurrentPrompt] = useState('');
    const [isGenerating, setIsGenerating] = useState(false);
    const messagesEndRef = useRef(null);

    // Auto-compilation (Debounce 2000ms)
    useEffect(() => {
        if (!latexCode || isCompiling) return;
        if (compileTimeout) clearTimeout(compileTimeout);
        const timeoutId = setTimeout(() => {
            compileLatex();
        }, 2000);
        setCompileTimeout(timeoutId);
        return () => clearTimeout(timeoutId);
    }, [latexCode]);

    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [messages]);

    const compileLatex = async () => {
        setIsCompiling(true);
        setCompileError(false);
        try {
            const { data } = await axios.post(
                `${API_URL}/api/latex/compile`,
                { latexContent: latexCode, title: templateName, templateId: null },
                { headers: { Authorization: `Bearer ${session.access_token}` } }
            );

            if (data.document?.pdf_url) {
                setPdfUrl(data.document.pdf_url);
            }
        } catch (error) {
            console.error("Compilation error", error);
            setCompileError(true);
        } finally {
            setIsCompiling(false);
        }
    };

    const downloadPdf = () => {
        if (pdfUrl) {
            window.open(pdfUrl, '_blank');
        }
    };

    const handleSendMessage = async (e) => {
        e.preventDefault();
        if (!currentPrompt.trim() || isGenerating) return;

        const userMessage = currentPrompt.trim();
        setMessages(prev => [...prev, { role: 'user', content: userMessage }]);
        setCurrentPrompt('');
        setIsGenerating(true);

        try {
            setMessages(prev => [...prev, { role: 'assistant', content: '' }]);

            // Modification systémique du prompt pour forcer la création de TEMPLATE
            const templatePrompt = `L'utilisateur souhaite créer un TEMPLATE LaTeX réutilisable.
Il ne veut pas le contenu final, mais la STRUCTURE et la MISE EN PAGE.
Demande: ${userMessage}`;

            const response = await fetch(`${API_URL}/api/chat`, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${session.access_token}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    prompt: templatePrompt,
                    history: messages.map(m => ({ role: m.role, content: m.content })),
                    currentLatex: latexCode
                })
            });

            if (!response.ok) throw new Error('Erreur réseau');

            const reader = response.body.getReader();
            const decoder = new TextDecoder("utf-8");
            let assistantFullResponse = '';

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                const chunk = decoder.decode(value, { stream: true });
                const lines = chunk.split('\n');

                for (const line of lines) {
                    if (line.trim() === 'data: [DONE]') break;
                    if (line.startsWith('data: ')) {
                        try {
                            const data = JSON.parse(line.replace(/^data: /, ''));
                            if (data.error) throw new Error(data.error);
                            if (data.content) {
                                assistantFullResponse += data.content;

                                setMessages(prev => {
                                    const newMessages = [...prev];
                                    newMessages[newMessages.length - 1].content =
                                        assistantFullResponse.replace(/```(?:latex|tex)?\s*[\s\S]*?(?:```|$)/g, '\n*[Génération du template LaTeX en cours...]*\n').trim();
                                    return newMessages;
                                });

                                const match = assistantFullResponse.match(/```(?:latex|tex)?\s*([\s\S]*?)(?:```|$)/);
                                if (match && match[1]) {
                                    setLatexCode(match[1].trim());
                                }
                            }
                        } catch (e) { }
                    }
                }
            }

            setMessages(prev => {
                const newMessages = [...prev];
                newMessages[newMessages.length - 1].content =
                    assistantFullResponse.replace(/```(?:latex|tex)?\s*[\s\S]*?(?:```|$)/g, '\n*[Template LaTeX mis à jour]*\n').trim();
                return newMessages;
            });

        } catch (error) {
            console.error("Erreur Chat API", error);
            const errorMsg = error.message || "Erreur de génération du template.";
            setMessages(prev => {
                const newMsgs = [...prev];
                if (newMsgs[newMsgs.length - 1].role === 'assistant') {
                    newMsgs[newMsgs.length - 1].content = errorMsg;
                } else {
                    newMsgs.push({ role: 'assistant', content: errorMsg });
                }
                return newMsgs;
            });
            alert(errorMsg);
        } finally {
            setIsGenerating(false);
        }
    };

    const handleSaveTemplate = async () => {
        if (!templateName.trim()) {
            alert('Veuillez donner un nom à votre template');
            return;
        }

        setIsSaving(true);
        try {
            await axios.post(
                `${API_URL}/api/templates`,
                { name: templateName, latexContent: latexCode },
                { headers: { Authorization: `Bearer ${session.access_token}` } }
            );
            alert('Template sauvegardé avec succès ! Vous pouvez maintenant l\'utiliser sur le Dashboard.');
            navigate('/');
        } catch (error) {
            console.error("Erreur de sauvegarde", error);
            alert("Impossible de sauvegarder le template.");
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <div className="dashboard-wrapper">
            {/* Colonne Chat IA (Gauche) */}
            <div className="chat-panel">
                <div style={{ padding: '0.75rem 1rem', borderBottom: '1px solid var(--border-color)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <button onClick={() => navigate('/')} className="btn" style={{ background: 'transparent', padding: '4px', border: 'none' }} title="Retour au Dashboard">
                        <ChevronLeft size={20} color="var(--text-secondary)" />
                    </button>
                    <h3 style={{ fontSize: '0.9rem', fontWeight: '500', display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <Bot size={16} /> IA Création de Template
                    </h3>
                </div>

                {/* Messages */}
                <div style={{ flex: 1, overflowY: 'auto', padding: '1rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                    {messages.map((msg, index) => (
                        <div key={index} style={{
                            display: 'flex',
                            flexDirection: msg.role === 'user' ? 'row-reverse' : 'row',
                            gap: '10px'
                        }}>
                            <div style={{
                                width: '28px', height: '28px', borderRadius: '4px', flexShrink: 0,
                                backgroundColor: msg.role === 'user' ? 'var(--bg-panel)' : 'var(--bg-dark)',
                                border: '1px solid var(--border-color)',
                                display: 'flex', alignItems: 'center', justifyContent: 'center'
                            }}>
                                {msg.role === 'user' ? <User size={14} /> : <Bot size={14} />}
                            </div>
                            <div className={`chat-bubble ${msg.role === 'assistant' ? 'bubble-ai' : 'bubble-user'}`}>
                                {msg.content}
                            </div>
                        </div>
                    ))}
                    <div ref={messagesEndRef} />
                </div>

                <div style={{ padding: '1rem', borderTop: '1px solid var(--border-color)', backgroundColor: 'var(--bg-surface)' }}>
                    <form onSubmit={handleSendMessage} style={{ display: 'flex', gap: '8px' }}>
                        <input
                            type="text"
                            className="input-field"
                            placeholder="Structurez mon code LaTeX..."
                            value={currentPrompt}
                            onChange={(e) => setCurrentPrompt(e.target.value)}
                            style={{ flex: 1, marginBottom: 0 }}
                        />
                        <button type="submit" className="btn btn-primary" disabled={isGenerating}>
                            {isGenerating ? <div className="loader" style={{ width: '16px', height: '16px' }} /> : <Send size={18} />}
                        </button>
                    </form>
                </div>
            </div>

            {/* Colonne Centrale : Éditeur LaTeX */}
            <div className="editor-panel">
                <div style={{ padding: '0.75rem 1rem', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'var(--bg-surface)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
                        <FileText size={18} color="var(--text-secondary)" />
                        <input
                            type="text"
                            className="input-field"
                            value={templateName}
                            onChange={(e) => setTemplateName(e.target.value)}
                            style={{ marginBottom: 0, minWidth: '200px', padding: '6px 10px' }}
                            placeholder="Nom du Template"
                        />
                    </div>
                    
                    <div style={{ display: 'flex', gap: '10px' }}>
                        <button onClick={compileLatex} className="btn btn-secondary" disabled={isCompiling}>
                            {isCompiling ? <RefreshCw size={16} className="loader" style={{ border: 'none' }} /> : <Play size={16} />}
                            <span>Essayer</span>
                        </button>
                        <button onClick={handleSaveTemplate} className="btn btn-primary" disabled={isSaving}>
                            <Save size={16} />
                            <span>Sauvegarder</span>
                        </button>
                    </div>
                </div>
                <div style={{ flex: 1 }}>
                    <Editor
                        height="100%"
                        defaultLanguage="latex"
                        theme="vs-dark"
                        value={latexCode}
                        onChange={(val) => setLatexCode(val)}
                        options={{ minimap: { enabled: false }, fontSize: 14, wordWrap: 'on', padding: { top: 16 } }}
                    />
                </div>
            </div>

            {/* Colonne Droite : Prévisualisation PDF */}
            <div className="preview-panel">
                <div style={{ padding: '0.75rem 1rem', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'var(--bg-surface)' }}>
                    <h3 style={{ fontSize: '1rem', fontWeight: '500', color: 'var(--text-primary)' }}>Prévisualisation du Template</h3>
                    {pdfUrl && (
                        <button onClick={downloadPdf} className="btn btn-secondary" style={{ padding: '0.25rem 0.75rem' }}>
                            <Download size={16} /> Télécharger
                        </button>
                    )}
                </div>
                <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {isCompiling ? (
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1rem', color: '#4b5563' }}>
                            <RefreshCw size={32} className="loader" style={{ borderColor: '#3b82f6', borderTopColor: 'transparent', border: 'none' }} />
                            <p>Compilation du template...</p>
                        </div>
                    ) : pdfUrl ? (
                        <iframe
                            src={`${pdfUrl}#toolbar=0&navpanes=0&scrollbar=0`}
                            width="100%"
                            height="100%"
                            style={{ border: 'none' }}
                            title="PDF Preview"
                        />
                    ) : compileError ? (
                        <div style={{ color: 'var(--danger)', textAlign: 'center' }}>
                            <FileText size={48} style={{ opacity: 0.5, margin: '0 auto 1rem' }} />
                            <p>Erreur lors de la compilation</p>
                        </div>
                    ) : (
                        <div style={{ color: '#4b5563', textAlign: 'center' }}>
                            <FileText size={48} style={{ opacity: 0.5, margin: '0 auto 1rem' }} />
                            <p>Visualisation du brouillon ici.</p>
                        </div>
                    )}
                </div>
            </div>
            
        </div>
    );
};

export default Templates;

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Editor from '@monaco-editor/react';
import { Bot, ChevronLeft, Download, FileText, Play, RefreshCw, Save, Send, User } from 'lucide-react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/useAuth';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';

const extractCompletedLatexBlock = (responseText) => {
    const match = responseText.match(/```(?:latex|tex)?\s*([\s\S]*?)```/);
    if (match?.[1]) {
        const candidate = match[1].trim();
        const hasDocumentBounds = candidate.includes('\\begin{document}') && candidate.includes('\\end{document}');

        if (hasDocumentBounds) {
            return candidate;
        }
    }

    const fallbackMatch = responseText.match(/(\\documentclass[\s\S]*?\\end\{document\})/);
    if (!fallbackMatch?.[1]) {
        return null;
    }

    const candidate = fallbackMatch[1].trim();
    const hasDocumentBounds = candidate.includes('\\begin{document}') && candidate.includes('\\end{document}');

    return hasDocumentBounds ? candidate : null;
};

const extractStreamingLatexDraft = (responseText) => {
    const openFenceMatch = responseText.match(/```(?:latex|tex)?\s*([\s\S]*)$/);
    if (openFenceMatch?.[1]) {
        return openFenceMatch[1].trimStart();
    }

    const rawDocumentMatch = responseText.match(/(\\documentclass[\s\S]*)$/);
    if (rawDocumentMatch?.[1]) {
        return rawDocumentMatch[1].trimStart();
    }

    return null;
};

const hasValidDocumentBounds = (latex) => latex.includes('\\begin{document}') && latex.includes('\\end{document}');

const Templates = () => {
    const { session } = useAuth();
    const navigate = useNavigate();
    const [templateName, setTemplateName] = useState('Nouveau template');
    const [latexCode, setLatexCode] = useState(`\\documentclass{article}
\\usepackage[utf8]{inputenc}

% Ajoutez vos styles et reglages ici

\\begin{document}
% Le contenu genere par l'IA viendra ci-dessous
\\end{document}
`);
    const [streamingLatexDraft, setStreamingLatexDraft] = useState(null);
    const [isSaving, setIsSaving] = useState(false);
    const [pdfUrl, setPdfUrl] = useState(null);
    const [isCompiling, setIsCompiling] = useState(false);
    const [compileError, setCompileError] = useState(null);
    const [messages, setMessages] = useState([
        { role: 'assistant', content: "Je suis le generateur de templates. Decrivez la structure du document que vous souhaitez creer." }
    ]);
    const [currentPrompt, setCurrentPrompt] = useState('');
    const [isGenerating, setIsGenerating] = useState(false);
    const messagesEndRef = useRef(null);
    const compileTimeoutRef = useRef(null);
    const latestLatexRef = useRef(`\\documentclass{article}
\\usepackage[utf8]{inputenc}

% Ajoutez vos styles et reglages ici

\\begin{document}
% Le contenu genere par l'IA viendra ci-dessous
\\end{document}
`);
    const displayedLatexRef = useRef(`\\documentclass{article}
\\usepackage[utf8]{inputenc}

% Ajoutez vos styles et reglages ici

\\begin{document}
% Le contenu genere par l'IA viendra ci-dessous
\\end{document}
`);

    const updateLatexCode = useCallback((nextLatex) => {
        latestLatexRef.current = nextLatex;
        displayedLatexRef.current = nextLatex;
        setLatexCode(nextLatex);
    }, []);

    const applyStreamingDraft = useCallback((draftLatex) => {
        setStreamingLatexDraft(draftLatex);
        displayedLatexRef.current = draftLatex;
        setLatexCode(draftLatex);
    }, []);

    const resetStreamingDraft = useCallback(() => {
        setStreamingLatexDraft(null);
        displayedLatexRef.current = latestLatexRef.current;
        setLatexCode(latestLatexRef.current);
    }, []);

    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages]);

    const compileLatexPreview = useCallback(async () => {
        const currentLatex = latestLatexRef.current;

        if (!currentLatex.trim()) {
            return;
        }

        if (!hasValidDocumentBounds(currentLatex)) {
            setCompileError("Document LaTeX incomplet: \\begin{document} ou \\end{document} manquant.");
            return;
        }

        setIsCompiling(true);
        setCompileError(null);

        try {
            const { data } = await axios.post(
                `${API_URL}/api/latex/compile`,
                {
                    latexContent: currentLatex,
                    title: templateName,
                    templateId: null,
                    saveDocument: false
                },
                { headers: { Authorization: `Bearer ${session.access_token}` } }
            );

            setPdfUrl(data.pdfUrl || null);
        } catch (error) {
            console.error('Compilation error', error);
            setCompileError(error.response?.data?.error || error.message || 'Erreur de compilation');
        } finally {
            setIsCompiling(false);
        }
    }, [session.access_token, templateName]);

    useEffect(() => {
        if (streamingLatexDraft) {
            return undefined;
        }

        if (compileTimeoutRef.current) {
            clearTimeout(compileTimeoutRef.current);
        }

        compileTimeoutRef.current = setTimeout(() => {
            void compileLatexPreview();
        }, 2000);

        return () => {
            if (compileTimeoutRef.current) {
                clearTimeout(compileTimeoutRef.current);
            }
        };
    }, [compileLatexPreview, latexCode, streamingLatexDraft]);

    const downloadPdf = () => {
        if (pdfUrl) {
            window.open(pdfUrl, '_blank');
        }
    };

    const handleSendMessage = async (event) => {
        event.preventDefault();
        if (!currentPrompt.trim() || isGenerating) {
            return;
        }

        const userMessage = currentPrompt.trim();
        const latexBeforeRequest = latestLatexRef.current;
        setMessages((prev) => [...prev, { role: 'user', content: userMessage }, { role: 'assistant', content: '' }]);
        setCurrentPrompt('');
        setIsGenerating(true);
        setStreamingLatexDraft(null);

        try {
            const templatePrompt = `L'utilisateur souhaite creer un template LaTeX reutilisable.
Il veut la structure et la mise en page, pas le contenu final.
Demande: ${userMessage}`;

            const response = await fetch(`${API_URL}/api/chat`, {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${session.access_token}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    prompt: templatePrompt,
                    history: messages.map((message) => ({ role: message.role, content: message.content })),
                    currentLatex: latestLatexRef.current
                })
            });

            if (!response.ok) {
                throw new Error('Erreur reseau');
            }

            const reader = response.body?.getReader();
            if (!reader) {
                throw new Error('Streaming indisponible.');
            }

            const decoder = new TextDecoder('utf-8');
            let assistantFullResponse = '';

            while (true) {
                const { done, value } = await reader.read();
                if (done) {
                    break;
                }

                const chunk = decoder.decode(value, { stream: true });
                const lines = chunk.split('\n');

                for (const line of lines) {
                    if (line.trim() === 'data: [DONE]') {
                        break;
                    }

                    if (!line.startsWith('data: ')) {
                        continue;
                    }

                    try {
                        const data = JSON.parse(line.replace(/^data: /, ''));
                        if (data.error) {
                            throw new Error(data.error);
                        }

                        if (!data.content) {
                            continue;
                        }

                        assistantFullResponse += data.content;

                        setMessages((prev) => {
                            const nextMessages = [...prev];
                            nextMessages[nextMessages.length - 1].content = assistantFullResponse
                                .replace(/```(?:latex|tex)?\s*[\s\S]*?(?:```|$)/g, '\n*[Generation du template LaTeX en cours...]*\n')
                                .trim();
                            return nextMessages;
                        });

                        const completedLatex = extractCompletedLatexBlock(assistantFullResponse);
                        if (completedLatex) {
                            setStreamingLatexDraft(null);
                            updateLatexCode(completedLatex);
                            continue;
                        }

                        const streamingLatex = extractStreamingLatexDraft(assistantFullResponse);
                        if (streamingLatex) {
                            applyStreamingDraft(streamingLatex);
                        }
                    } catch (error) {
                        console.error('Erreur parsing SSE template:', error);
                    }
                }
            }

            const finalLatex = extractCompletedLatexBlock(assistantFullResponse);
            const finalStreamingDraft = extractStreamingLatexDraft(assistantFullResponse);
            const displayedLatex = displayedLatexRef.current;
            const latexWasUpdated = Boolean(finalLatex && finalLatex !== latexBeforeRequest);
            const draftWasUpdated = Boolean(finalStreamingDraft && finalStreamingDraft !== latexBeforeRequest);
            const visibleDraftWasUpdated = displayedLatex !== latexBeforeRequest;

            if (finalLatex) {
                setStreamingLatexDraft(null);
                updateLatexCode(finalLatex);
            } else if (finalStreamingDraft) {
                applyStreamingDraft(finalStreamingDraft);
            } else if (visibleDraftWasUpdated) {
                setStreamingLatexDraft(displayedLatex);
            } else {
                resetStreamingDraft();
            }

            setMessages((prev) => {
                const nextMessages = [...prev];
                nextMessages[nextMessages.length - 1].content = assistantFullResponse
                    .replace(
                        /```(?:latex|tex)?\s*[\s\S]*?(?:```|$)/g,
                        latexWasUpdated
                            ? '\n*[Template LaTeX mis a jour]*\n'
                            : draftWasUpdated || visibleDraftWasUpdated
                                ? '\n*[Brouillon LaTeX affiche en direct, reponse incomplete]*\n'
                                : '\n*[Aucun changement LaTeX valide detecte]*\n'
                    )
                    .trim();
                return nextMessages;
            });
        } catch (error) {
            console.error('Erreur Chat API', error);
            resetStreamingDraft();
            const errorMsg = error.message || 'Erreur de generation du template.';
            setMessages((prev) => {
                const nextMessages = [...prev];
                nextMessages[nextMessages.length - 1].content = errorMsg;
                return nextMessages;
            });
        } finally {
            setIsGenerating(false);
        }
    };

    const handleSaveTemplate = async () => {
        if (!templateName.trim()) {
            setCompileError('Veuillez donner un nom a votre template.');
            return;
        }

        setIsSaving(true);

        try {
            await axios.post(
                `${API_URL}/api/templates`,
                { name: templateName, latexContent: latexCode },
                { headers: { Authorization: `Bearer ${session.access_token}` } }
            );
            navigate('/');
        } catch (error) {
            console.error('Erreur de sauvegarde', error);
            setCompileError("Impossible de sauvegarder le template.");
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <div className="dashboard-wrapper">
            <div className="chat-panel">
                <div style={{ padding: '0.75rem 1rem', borderBottom: '1px solid var(--border-color)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <button onClick={() => navigate('/')} className="btn" style={{ background: 'transparent', padding: '4px', border: 'none' }} title="Retour au dashboard">
                        <ChevronLeft size={20} color="var(--text-secondary)" />
                    </button>
                    <h3 style={{ fontSize: '0.9rem', fontWeight: '500', display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <Bot size={16} /> IA creation de template
                    </h3>
                </div>

                <div style={{ flex: 1, overflowY: 'auto', padding: '1rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                    {messages.map((msg, index) => (
                        <div
                            key={`${msg.role}-${index}`}
                            style={{
                                display: 'flex',
                                flexDirection: msg.role === 'user' ? 'row-reverse' : 'row',
                                gap: '10px'
                            }}
                        >
                            <div
                                style={{
                                    width: '28px',
                                    height: '28px',
                                    borderRadius: '4px',
                                    flexShrink: 0,
                                    backgroundColor: msg.role === 'user' ? 'var(--bg-panel)' : 'var(--bg-dark)',
                                    border: '1px solid var(--border-color)',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center'
                                }}
                            >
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
                            onChange={(event) => setCurrentPrompt(event.target.value)}
                            style={{ flex: 1, marginBottom: 0 }}
                        />
                        <button type="submit" className="btn btn-primary" disabled={isGenerating}>
                            {isGenerating ? <div className="loader" style={{ width: '16px', height: '16px' }} /> : <Send size={18} />}
                        </button>
                    </form>
                </div>
            </div>

            <div className="editor-panel">
                <div style={{ padding: '0.75rem 1rem', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'var(--bg-surface)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
                        <FileText size={18} color="var(--text-secondary)" />
                        <input
                            type="text"
                            className="input-field"
                            value={templateName}
                            onChange={(event) => setTemplateName(event.target.value)}
                            style={{ marginBottom: 0, minWidth: '200px', padding: '6px 10px' }}
                            placeholder="Nom du template"
                        />
                    </div>

                    <div style={{ display: 'flex', gap: '10px' }}>
                        <button onClick={compileLatexPreview} className="btn btn-secondary" disabled={isCompiling}>
                            {isCompiling ? <RefreshCw size={16} className="loader" style={{ border: 'none' }} /> : <Play size={16} />}
                            <span>Apercu</span>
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
                        onChange={(value) => {
                            setStreamingLatexDraft(null);
                            displayedLatexRef.current = value ?? '';
                            updateLatexCode(value ?? '');
                        }}
                        options={{ minimap: { enabled: false }, fontSize: 14, wordWrap: 'on', padding: { top: 16 } }}
                    />
                </div>
            </div>

            <div className="preview-panel">
                <div style={{ padding: '0.75rem 1rem', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'var(--bg-surface)' }}>
                    <h3 style={{ fontSize: '1rem', fontWeight: '500', color: 'var(--text-primary)' }}>Previsualisation du template</h3>
                    {pdfUrl && (
                        <button onClick={downloadPdf} className="btn btn-secondary" style={{ padding: '0.25rem 0.75rem' }}>
                            <Download size={16} /> Telecharger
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
                        <div style={{ color: 'var(--danger)', textAlign: 'center', padding: '1rem' }}>
                            <FileText size={48} style={{ opacity: 0.5, margin: '0 auto 1rem' }} />
                            <p>{compileError}</p>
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

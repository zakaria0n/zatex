import React, { useCallback, useEffect, useRef, useState } from 'react';
import Editor from '@monaco-editor/react';
import { Bot, Download, FileText, Paperclip, Play, RefreshCw, Save, Send, User } from 'lucide-react';
import axios from 'axios';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.mjs?url';
import { useAuth } from '../context/useAuth';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';
const INITIAL_LATEX = `\\documentclass{article}
\\usepackage[utf8]{inputenc}
\\begin{document}

\\end{document}
`;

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

const Dashboard = () => {
    const { session, userProfile } = useAuth();
    const [latexCode, setLatexCode] = useState(INITIAL_LATEX);
    const [streamingLatexDraft, setStreamingLatexDraft] = useState(null);
    const [pdfUrl, setPdfUrl] = useState(null);
    const [isCompiling, setIsCompiling] = useState(false);
    const [isSavingDocument, setIsSavingDocument] = useState(false);
    const [compileError, setCompileError] = useState(null);
    const [templates, setTemplates] = useState([]);
    const [selectedTemplateId, setSelectedTemplateId] = useState('');
    const [messages, setMessages] = useState([
        { role: 'assistant', content: "Bonjour. Je suis l'assistant ZATEX. Que souhaitez-vous generer en LaTeX aujourd'hui ?" }
    ]);
    const [currentPrompt, setCurrentPrompt] = useState('');
    const [isGenerating, setIsGenerating] = useState(false);
    const [selectedFile, setSelectedFile] = useState(null);
    const messagesEndRef = useRef(null);
    const compileTimeoutRef = useRef(null);
    const initialDocumentSeededRef = useRef(false);
    const latestLatexRef = useRef(INITIAL_LATEX);
    const displayedLatexRef = useRef(INITIAL_LATEX);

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
        if (!userProfile?.full_name || initialDocumentSeededRef.current) {
            return;
        }

        initialDocumentSeededRef.current = true;
        updateLatexCode(`\\documentclass{article}
\\usepackage[utf8]{inputenc}
\\title{Bienvenue sur ZATEX}
\\author{${userProfile.full_name}}
\\date{\\today}

\\begin{document}
\\maketitle
\\section{Introduction}
Ceci est votre code LaTeX initialise automatiquement. Demandez a l'IA de le modifier ou de creer une structure personnalisee.
\\end{document}
`);
    }, [updateLatexCode, userProfile?.full_name]);

    useEffect(() => {
        const fetchTemplates = async () => {
            try {
                const { data } = await axios.get(`${API_URL}/api/templates`, {
                    headers: { Authorization: `Bearer ${session.access_token}` }
                });
                setTemplates(data.templates || []);
            } catch (error) {
                console.error('Erreur chargement templates', error);
            }
        };

        fetchTemplates();
    }, [session.access_token]);

    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages]);

    const compileLatex = useCallback(async ({ saveDocument = false } = {}) => {
        const currentLatex = latestLatexRef.current;

        if (!currentLatex.trim()) {
            return;
        }

        if (!hasValidDocumentBounds(currentLatex)) {
            if (!saveDocument) {
                setCompileError("Document LaTeX incomplet: \\begin{document} ou \\end{document} manquant.");
            }
            return;
        }

        if (saveDocument) {
            setIsSavingDocument(true);
        } else {
            setIsCompiling(true);
        }

        setCompileError(null);

        try {
            const { data } = await axios.post(
                `${API_URL}/api/latex/compile`,
                {
                    latexContent: currentLatex,
                    title: 'Document',
                    templateId: selectedTemplateId || null,
                    saveDocument
                },
                { headers: { Authorization: `Bearer ${session.access_token}` } }
            );

            if (saveDocument && data.document?.pdf_url) {
                setPdfUrl(data.document.pdf_url);
                return;
            }

            if (!saveDocument && data.pdfUrl) {
                setPdfUrl(data.pdfUrl);
            }
        } catch (error) {
            console.error('Compilation error', error);
            const errMsg = error.response?.data?.error || error.message || 'Erreur de compilation inconnue';
            setCompileError(errMsg);
        } finally {
            if (saveDocument) {
                setIsSavingDocument(false);
            } else {
                setIsCompiling(false);
            }
        }
    }, [selectedTemplateId, session.access_token]);

    const compileLatexPreview = useCallback(async () => compileLatex({ saveDocument: false }), [compileLatex]);

    const saveDocument = async () => compileLatex({ saveDocument: true });

    useEffect(() => {
        if (!latexCode) {
            return undefined;
        }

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
    }, [compileLatexPreview, latexCode, selectedTemplateId, streamingLatexDraft]);

    const downloadPdf = () => {
        if (pdfUrl) {
            window.open(pdfUrl, '_blank');
        }
    };

    const extractTextFromPdf = async (file) => {
        const arrayBuffer = await file.arrayBuffer();
        const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
        let text = '';
        const maxPages = Math.min(pdf.numPages, 30);

        for (let index = 1; index <= maxPages; index += 1) {
            const page = await pdf.getPage(index);
            const content = await page.getTextContent();
            const strings = content.items.map((item) => item.str);
            text += `${strings.join(' ')}\n`;
        }

        return text;
    };

    const buildChatPayload = async (userMessage) => {
        const formData = new FormData();
        const selectedTemplateObj = templates.find((template) => template.id === selectedTemplateId);

        formData.append('prompt', userMessage);
        formData.append('history', JSON.stringify(messages.map((message) => ({
            role: message.role,
            content: message.content
        }))));
        formData.append('currentLatex', latestLatexRef.current);
        formData.append('templateContent', selectedTemplateObj ? selectedTemplateObj.latex_content : '');

        if (selectedFile) {
            formData.append('file', selectedFile);
        }

        return formData;
    };

    const handleSendMessage = async (event) => {
        event.preventDefault();

        if ((!currentPrompt.trim() && !selectedFile) || isGenerating) {
            return;
        }

        const userMessage = currentPrompt.trim() || 'Analyse ce fichier et aide-moi a mettre a jour le document.';
        const fileName = selectedFile ? selectedFile.name : null;
        const displayMessage = fileName ? `${userMessage}\n[Fichier joint: ${fileName}]` : userMessage;
        const latexBeforeRequest = latestLatexRef.current;

        setMessages((prev) => [...prev, { role: 'user', content: displayMessage }, { role: 'assistant', content: '' }]);
        setCurrentPrompt('');
        setIsGenerating(true);
        setStreamingLatexDraft(null);

        try {
            if (selectedFile && selectedFile.type === 'application/pdf') {
                await extractTextFromPdf(selectedFile);
            }

            const response = await fetch(`${API_URL}/api/chat`, {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${session.access_token}`
                },
                body: await buildChatPayload(userMessage)
            });

            if (!response.ok) {
                const errData = await response.json();
                throw new Error(errData.error || 'Erreur reseau');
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
                                .replace(/```(?:latex|tex)?\s*[\s\S]*?(?:```|$)/g, '\n*[Generation du code LaTeX en cours...]*\n')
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
                        console.error('Erreur parsing SSE chat:', error);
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
                            ? '\n*[Code LaTeX mis a jour]*\n'
                            : draftWasUpdated || visibleDraftWasUpdated
                                ? '\n*[Brouillon LaTeX affiche en direct, reponse incomplete]*\n'
                                : '\n*[Aucun changement LaTeX valide detecte]*\n'
                    )
                    .trim();
                return nextMessages;
            });

            setSelectedFile(null);
        } catch (error) {
            console.error('Erreur Chat API', error);
            resetStreamingDraft();
            const errorMsg = error.message || "Desole, une erreur s'est produite avec l'IA.";
            setMessages((prev) => {
                const nextMessages = [...prev];
                nextMessages[nextMessages.length - 1].content = errorMsg;
                return nextMessages;
            });
        } finally {
            setIsGenerating(false);
        }
    };

    return (
        <div className="dashboard-wrapper">
            <div className="chat-panel">
                <div style={{ padding: '0.75rem 1rem', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <h3 style={{ fontSize: '0.9rem', fontWeight: '500', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <Bot size={16} color="var(--text-secondary)" />
                        Assistant ZATEX
                    </h3>
                    <button
                        className="btn btn-secondary"
                        style={{ padding: '4px 8px', fontSize: '0.75rem' }}
                        title="Nouveau document"
                        onClick={() => {
                            setMessages([{ role: 'assistant', content: 'Nouveau document. Que souhaitez-vous generer ?' }]);
                            setStreamingLatexDraft(null);
                            updateLatexCode(INITIAL_LATEX);
                            setPdfUrl(null);
                            setCompileError(null);
                            setSelectedFile(null);
                        }}
                    >
                        <FileText size={14} /> Nouveau
                    </button>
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
                                {msg.role === 'user'
                                    ? <User size={14} color="var(--text-secondary)" />
                                    : <Bot size={14} color="var(--text-primary)" />}
                            </div>
                            <div className={`chat-bubble ${msg.role === 'assistant' ? 'bubble-ai' : 'bubble-user'}`}>
                                {msg.content}
                            </div>
                        </div>
                    ))}
                    <div ref={messagesEndRef} />
                </div>

                <div style={{ padding: '1rem', borderTop: '1px solid var(--border-color)', backgroundColor: 'var(--bg-surface)' }}>
                    {selectedFile && (
                        <div style={{ fontSize: '0.75rem', color: 'var(--success)', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                            <Paperclip size={12} /> {selectedFile.name}
                            <button
                                type="button"
                                onClick={() => setSelectedFile(null)}
                                style={{ background: 'none', border: 'none', color: 'var(--danger)', cursor: 'pointer', marginLeft: 'auto' }}
                            >
                                x
                            </button>
                        </div>
                    )}
                    <form onSubmit={handleSendMessage} style={{ display: 'flex', gap: '8px' }}>
                        <label
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                width: '40px',
                                backgroundColor: 'var(--bg-base)',
                                border: '1px solid var(--border-color)',
                                borderRadius: '6px',
                                cursor: 'pointer',
                                color: 'var(--text-secondary)',
                                transition: '0.2s'
                            }}
                        >
                            <Paperclip size={18} />
                            <input
                                type="file"
                                accept=".pdf,.txt,.md,.tex"
                                style={{ display: 'none' }}
                                onChange={(event) => setSelectedFile(event.target.files?.[0] || null)}
                            />
                        </label>
                        <input
                            type="text"
                            className="input-field"
                            placeholder="Generer un document..."
                            value={currentPrompt}
                            onChange={(event) => setCurrentPrompt(event.target.value)}
                            style={{ flex: 1, marginBottom: 0 }}
                        />
                        <button type="submit" className="btn btn-primary" style={{ padding: '0 12px' }} disabled={isGenerating}>
                            {isGenerating ? <div className="loader" style={{ width: '16px', height: '16px' }}></div> : <Send size={18} />}
                        </button>
                    </form>
                </div>
            </div>

            <div className="editor-panel">
                <div style={{ padding: '0.75rem 1rem', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'var(--bg-surface)' }}>
                    <div style={{ display: 'flex', gap: '15px', alignItems: 'center' }}>
                        <h3 style={{ fontSize: '1rem', fontWeight: '500', display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <FileText size={18} color="var(--text-secondary)" /> Source (.tex)
                        </h3>
                        <select
                            className="input-field"
                            style={{ padding: '4px 8px', fontSize: '0.8rem', width: 'auto', marginBottom: 0 }}
                            value={selectedTemplateId}
                            onChange={(event) => setSelectedTemplateId(event.target.value)}
                        >
                            <option value="">Aucun template (classique)</option>
                            {templates.map((template) => (
                                <option key={template.id} value={template.id}>{template.name}</option>
                            ))}
                        </select>
                    </div>
                    <div style={{ display: 'flex', gap: '10px' }}>
                        <button onClick={compileLatexPreview} className="btn btn-secondary" disabled={isCompiling}>
                            {isCompiling ? <RefreshCw size={16} className="loader" style={{ border: 'none' }} /> : <Play size={16} />}
                            <span>Apercu</span>
                        </button>
                        <button onClick={saveDocument} className="btn btn-primary" disabled={isSavingDocument}>
                            {isSavingDocument ? <RefreshCw size={16} className="loader" style={{ border: 'none' }} /> : <Save size={16} />}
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
                        options={{
                            minimap: { enabled: false },
                            fontSize: 14,
                            wordWrap: 'on',
                            padding: { top: 16 }
                        }}
                    />
                </div>
            </div>

            <div className="preview-panel">
                <div style={{ padding: '0.75rem 1rem', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'var(--bg-surface)' }}>
                    <h3 style={{ fontSize: '1rem', fontWeight: '500', color: 'var(--text-primary)' }}>Previsualisation</h3>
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
                            <p>Compilation en cours (pdfLaTeX)...</p>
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
                        <div style={{ width: '100%', height: '100%', overflow: 'auto', padding: '1rem', boxSizing: 'border-box' }}>
                            <div
                                style={{
                                    backgroundColor: '#1a0000',
                                    border: '1px solid #7f1d1d',
                                    borderRadius: '8px',
                                    padding: '1rem',
                                    color: '#fca5a5',
                                    fontFamily: '"Fira Mono", "Courier New", monospace',
                                    fontSize: '0.78rem',
                                    lineHeight: '1.6',
                                    whiteSpace: 'pre-wrap',
                                    wordBreak: 'break-word'
                                }}
                            >
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '0.75rem', borderBottom: '1px solid #7f1d1d', paddingBottom: '0.5rem' }}>
                                    <span style={{ color: '#f87171', fontWeight: '600', fontSize: '0.85rem', fontFamily: 'inherit' }}>Erreur de compilation pdfLaTeX</span>
                                </div>
                                {compileError.split('\n').map((line, index) => {
                                    const isErrorLine = line.startsWith('!');
                                    const isLineNumber = line.startsWith('l.');

                                    return (
                                        <div
                                            key={`error-${index}`}
                                            style={{
                                                color: isErrorLine ? '#f87171' : isLineNumber ? '#fbbf24' : '#fca5a5',
                                                fontWeight: isErrorLine ? '700' : 'normal',
                                                paddingLeft: isLineNumber ? '1rem' : '0'
                                            }}
                                        >
                                            {line || '\u00A0'}
                                        </div>
                                    );
                                })}
                                <div style={{ marginTop: '1rem', borderTop: '1px solid #7f1d1d', paddingTop: '0.75rem', color: '#9ca3af', fontSize: '0.75rem' }}>
                                    Corrigez les lignes indiquees dans l'editeur puis relancez la compilation.
                                </div>
                            </div>
                        </div>
                    ) : (
                        <div style={{ color: '#4b5563', textAlign: 'center' }}>
                            <FileText size={48} style={{ opacity: 0.5, margin: '0 auto 1rem' }} />
                            <p>Cliquez sur "Apercu" pour generer le PDF.</p>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

export default Dashboard;

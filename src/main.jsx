import React, {useEffect, useMemo, useState} from 'react';
import {createRoot} from 'react-dom/client';
import './styles.css';

function childSections(topic, outline, parentKey = outline.key) {
    return (topic.blocks ?? []).flatMap((block, index) =>
        block.type === 'section' && ((block.blocks?.length ?? 0) > 0 || (block.runs?.length ?? 0) > 0) ? [{
            topic: block,
            outline,
            key: `${parentKey}/${index}`,
        }] : []);
}

function blockText(block) {
    if (block.type === 'section') {
        return [block.title, ...(block.blocks ?? []).map(blockText)].join(' ');
    }
    if (block.type === 'table') {
        return (block.cells ?? block.rows ?? []).flatMap(row => row.map(cell =>
            typeof cell === 'string' ? cell : (cell.blocks ?? []).map(blockText).join(' '))).join(' ');
    }
    return (block.runs ?? []).map(run => run.text ?? run.alt ?? '').join('');
}

function outlineSearchIndex(outline) {
    const records = [];
    function visit(card) {
        const content = (card.topic.blocks ?? [])
            .filter(block => block.type !== 'section')
            .map(blockText)
            .join(' ');
        records.push({
            ...card,
            searchText: `${card.topic.title} ${content}`.toLocaleLowerCase(),
        });
        childSections(card.topic, card.outline, card.key).forEach(visit);
    }
    childSections(outline, outline).forEach(visit);
    return records;
}

function colorClass(systemName) {
    const system = String(systemName ?? '').toLocaleLowerCase();
    if (system.includes('anatomy')) return 'flashcard-color-anatomy';
    if (system.includes('respiratory')) return 'flashcard-color-respiratory';
    if (system.includes('cardiovascular')) return 'flashcard-color-cardiovascular';
    if (system.includes('biochemistry')) return 'flashcard-color-biochemistry';
    const colors = ['green', 'violet', 'amber', 'teal', 'rose', 'blue', 'orange', 'indigo'];
    let hash = 2166136261;
    for (let index = 0; index < system.length; index++) {
        hash ^= system.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
    }
    return `flashcard-color-${colors[(hash >>> 0) % colors.length]}`;
}

function safeLink(value) {
    try {
        const url = new URL(value);
        return ['http:', 'https:'].includes(url.protocol) &&
            !url.username && !url.password &&
            url.hostname !== 'docs.google.com' &&
            !url.hostname.endsWith('.docs.google.com') ? url.href : '';
    } catch {
        return '';
    }
}

function StudyBlock({block, outline}) {
    if (block.type === 'section') {
        return <section className="answer-section" key={block.id ?? block.title}>
            {block.title && <h4>{block.title}</h4>}
            {(block.blocks ?? []).map((nested, index) => <StudyBlock key={nested.id ?? index} block={nested} outline={outline}/>)}
        </section>;
    }
    if (block.type === 'table') {
        const rows = block.cells ?? block.rows ?? [];
        return <div className="answer-table" role="region" aria-label="Flashcard table" tabIndex="0">
            <table><tbody>{rows.map((row, rowIndex) => <tr key={rowIndex}>
                {row.map((cell, cellIndex) => typeof cell === 'string'
                    ? <td key={cellIndex}>{cell}</td>
                    : <td key={cellIndex} rowSpan={cell.rowSpan ?? 1} colSpan={cell.colSpan ?? 1}>
                        {(cell.blocks ?? []).map((nested, index) => <StudyBlock key={nested.id ?? index} block={nested} outline={outline}/>)}
                    </td>)}
            </tr>)}</tbody></table>
        </div>;
    }

    const listStyle = block.list
        ? {paddingInlineStart: `${Math.max(0, Math.min(8, block.list.depth ?? 0)) * 1.25}rem`}
        : undefined;
    return <p className="answer-paragraph" style={listStyle}>
        {block.list && `${block.list.marker} `}
        {(block.runs ?? []).map((run, index) => {
            if (run.image) {
                return <img
                    className="answer-figure"
                    key={`image-${index}`}
                    src={`./assets/figures/${encodeURIComponent(outline.key)}/${encodeURIComponent(run.image)}`}
                    alt={run.alt ?? ''}
                    loading="lazy"
                    decoding="async"
                />;
            }
            if (run.equation) return <span className="answer-equation" key={`equation-${index}`}>[Equation unavailable]</span>;

            const Tag = run.shift === 'SUPERSCRIPT' ? 'sup' : run.shift === 'SUBSCRIPT' ? 'sub' : 'span';
            const style = {
                fontWeight: run.bold ? 'bold' : undefined,
                fontStyle: run.italic ? 'italic' : undefined,
                textDecoration: run.underline ? 'underline' : undefined,
            };
            if (/^[0-9a-f]{6}$/i.test(run.highlight ?? '')) {
                const color = run.highlight;
                style.backgroundColor = `#${color}`;
                const brightness = Number.parseInt(color.slice(0, 2), 16) * .299 +
                    Number.parseInt(color.slice(2, 4), 16) * .587 +
                    Number.parseInt(color.slice(4, 6), 16) * .114;
                style.color = brightness > 140 ? '#111' : '#fff';
            }
            const content = <Tag style={style}>{run.text ?? ''}</Tag>;
            const href = run.link ? safeLink(run.link) : '';
            return href
                ? <a key={`run-${index}`} href={href} target="_blank" rel="noopener noreferrer">{content}</a>
                : <span key={`run-${index}`}>{content}</span>;
        })}
    </p>;
}

function Answer({card}) {
    const blocks = card.topic.blocks ?? [];
    return <div className="flashcard-answer">
        {blocks.length
            ? blocks.map((block, index) => <StudyBlock key={block.id ?? index} block={block} outline={card.outline}/>)
            : <p className="answer-empty">No notes are available under this topic.</p>}
    </div>;
}

function Flashcard({card}) {
    const [flipped, setFlipped] = useState(false);
    const theme = colorClass(card.outline.system);
    return <article className={`flashcard-flip ${theme}`} data-flipped={flipped}>
        <div className="flashcard-inner">
            <button
                type="button"
                className="flashcard-face flashcard-front"
                aria-expanded={flipped}
                aria-label={`${flipped ? 'Show front of' : 'Reveal answer for'} ${card.topic.title}`}
                aria-hidden={flipped}
                inert={flipped}
                onClick={() => setFlipped(true)}
            >
                <strong>{card.topic.title}</strong>
            </button>
            <section
                className="flashcard-face flashcard-back"
                aria-hidden={!flipped}
                inert={!flipped}
                onClick={event => {
                    if (!event.target.closest('a, button')) setFlipped(false);
                }}
            >
                <h3>{card.topic.title}</h3>
                {flipped && <Answer card={card}/>}
            </section>
        </div>
    </article>;
}

function FlashcardGrid({cards}) {
    return <div className="flashcard-grid">
        {cards.map(card => <Flashcard key={card.key} card={card}/>)}
    </div>;
}

function App() {
    const [outlines, setOutlines] = useState(null);
    const [loadError, setLoadError] = useState('');
    const [category, setCategory] = useState('');
    const [selectedSubcategory, setSelectedSubcategory] = useState('');
    const [query, setQuery] = useState('');

    useEffect(() => {
        let cancelled = false;
        fetch(new URL('data/outlines.json', document.baseURI))
            .then(response => {
                if (!response.ok) throw new Error(`Flashcard data request failed (${response.status}).`);
                return response.json();
            })
            .then(data => {
                if (!Array.isArray(data.outlines)) throw new Error('Flashcard data is missing its outlines.');
                if (!cancelled) setOutlines(data.outlines);
            })
            .catch(error => {
                if (!cancelled) setLoadError(error.message);
            });
        return () => { cancelled = true; };
    }, []);

    const categories = useMemo(() => [...new Set((outlines ?? []).map(outline => outline.system))].sort(), [outlines]);
    const categoryOutlines = useMemo(() =>
        (outlines ?? []).filter(outline => !category || outline.system === category), [outlines, category]);
    const searchIndex = useMemo(() => (outlines ?? []).flatMap(outlineSearchIndex), [outlines]);
    const subcategories = useMemo(() =>
        category ? categoryOutlines.flatMap(outline => childSections(outline, outline)) : [], [category, categoryOutlines]);
    const activeSubcategory = subcategories.find(section => section.key === selectedSubcategory);
    const subcategoryCards = activeSubcategory
        ? childSections(activeSubcategory.topic, activeSubcategory.outline, activeSubcategory.key)
        : [];
    const visibleCards = subcategoryCards.length ? subcategoryCards : activeSubcategory ? [activeSubcategory] : [];
    const searchResults = useMemo(() => {
        const normalized = query.trim().toLocaleLowerCase();
        if (!normalized) return [];
        return searchIndex.filter(card =>
            (!category || card.outline.system === category) && card.searchText.includes(normalized));
    }, [category, query, searchIndex]);

    function chooseCategory(nextCategory) {
        setCategory(nextCategory);
        setQuery('');
        const nextOutline = (outlines ?? []).find(outline => !nextCategory || outline.system === nextCategory);
        const firstSubcategory = nextCategory && nextOutline
            ? childSections(nextOutline, nextOutline)[0]?.key ?? ''
            : '';
        setSelectedSubcategory(firstSubcategory);
    }

    function chooseSubcategory(key) {
        setSelectedSubcategory(key);
        setQuery('');
    }

    return <div className="site-shell">
        <div className="emerald-void" aria-hidden="true"/>
        <header className="site-header">
            <a className="wordmark" href="./">Medical Flashcards</a>
            <span className="header-note">Pick a topic. Flip to study.</span>
        </header>
        <main className="flashcards-main">
            <section className="hero">
                <p className="eyebrow">Study at your pace</p>
                <h1>Flashcards</h1>
                <p className="hero-copy">Choose a category and subcategory, or search for a topic.</p>
                <label className="search-field">
                    <span className="sr-only">Search flashcards</span>
                    <span aria-hidden="true" className="search-icon">⌕</span>
                    <input
                        type="search"
                        value={query}
                        onChange={event => setQuery(event.target.value)}
                        placeholder="Search flashcards"
                    />
                </label>
            </section>

            <nav className="category-nav" aria-label="Flashcard categories">
                <button type="button" aria-pressed={!category} onClick={() => chooseCategory('')}>All categories</button>
                {categories.map(name => <button
                    type="button"
                    key={name}
                    aria-pressed={category === name}
                    onClick={() => chooseCategory(name)}
                >{name}</button>)}
            </nav>

            <section className="gallery" aria-label="Flashcard gallery">
                {loadError
                    ? <p className="status error" role="alert">Could not load the flashcard collection: {loadError}</p>
                    : !outlines
                        ? <p className="status" role="status">Loading flashcards…</p>
                        : query
                            ? searchResults.length
                                ? <FlashcardGrid cards={searchResults}/>
                                : <p className="status" role="status">No flashcards match that search.</p>
                            : !category
                                ? <p className="status">Choose a category above to browse its subcategories.</p>
                                : !subcategories.length
                                    ? <p className="status">No subcategories are available for this category.</p>
                                    : <div className="subcategory-layout">
                                        <nav className="subcategory-nav" aria-label={`${category} subcategories`}>
                                            {subcategories.map(section => <button
                                                type="button"
                                                key={section.key}
                                                aria-pressed={section.key === selectedSubcategory}
                                                onClick={() => chooseSubcategory(section.key)}
                                            >{section.topic.title}</button>)}
                                        </nav>
                                        <div className="subcategory-gallery">
                                            <h3>{activeSubcategory?.topic.title ?? 'Subcategory'}</h3>
                                            {visibleCards.length
                                                ? <FlashcardGrid cards={visibleCards}/>
                                                : <p className="status">No flashcards are available in this subcategory.</p>}
                                        </div>
                                    </div>}
            </section>
        </main>
    </div>;
}

createRoot(document.getElementById('root')).render(<App/>);

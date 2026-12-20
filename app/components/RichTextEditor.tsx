"use client";
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import 'react-quill-new/dist/quill.snow.css';

const ReactQuill = dynamic(() => import('react-quill-new'), { 
  ssr: false,
  loading: () => <div className="h-48 bg-gray-50 animate-pulse rounded-lg border border-gray-200"></div>
});

/**
 * Who changed the text, as Quill reports it: "user" is the admin typing or
 * using the toolbar; "api" is the editor itself or the page setting the value
 * (when Quill opens stored HTML it may rewrite it — plain text gets a <p>,
 * spaces and &nbsp; are normalised — and says so with "api"); "silent" is a
 * change Quill does not announce to listeners.
 */
export type RichTextChangeSource = "user" | "api" | "silent";

interface RichTextEditorProps {
  value: string;
  /** `source` lets a page that guards unsaved changes tell a rewrite from an edit. A caller that only wants the text can pass a state setter: the extra argument is a string, which React ignores. */
  onChange: (content: string, source?: RichTextChangeSource) => void;
  placeholder?: string;
}

export default function RichTextEditor({ value, onChange, placeholder }: RichTextEditorProps) {
  // The handler Quill is given never changes, whatever the page passes: a page
  // that hands in a fresh function on every render (to say which field it is)
  // would otherwise make every editor on it re-render on every keystroke. It
  // always calls the latest `onChange`.
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });
  const handleChange = useCallback(
    (html: string, _delta: unknown, source: RichTextChangeSource) => onChangeRef.current(html, source),
    []
  );

  const modules = useMemo(() => ({
    toolbar: [
      [{ 'size': [] }],
      ['bold', 'italic', 'underline', 'strike'],
      [{ 'color': [] }, { 'background': [] }],
      // Left / centre / right / justify. Written as a ql-align-* class on the
      // paragraph, which the pages style through `rich-text` (globals.css).
      [{ 'align': [] }],
      [{ 'list': 'ordered'}, { 'list': 'bullet' }],
      ['clean']
    ],
  }), []);

  return (
    <div className="rich-text-editor rounded-lg overflow-hidden border border-gray-300 focus-within:border-orange-500 focus-within:ring-1 focus-within:ring-orange-500 transition-colors [&_.ql-toolbar]:border-none [&_.ql-toolbar]:border-b [&_.ql-toolbar]:border-gray-300 [&_.ql-toolbar]:bg-gray-50 [&_.ql-container]:border-none [&_.ql-editor]:min-h-[150px] [&_.ql-editor]:text-base">
      <ReactQuill
        theme="snow"
        value={value}
        onChange={handleChange}
        modules={modules}
        placeholder={placeholder}
      />
    </div>
  );
}

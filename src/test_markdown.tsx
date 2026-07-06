import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeRaw from 'rehype-raw';
import rehypeKatex from 'rehype-katex';

const md1 = `17\\. madde.`;
const md2 = `17. madde.`;
console.log("Escape:", renderToStaticMarkup(React.createElement(ReactMarkdown, {
    remarkPlugins: [remarkMath],
    rehypePlugins: [[rehypeRaw as any], [rehypeKatex, {strict: false}]],
    children: md1
})));

console.log("Normal:", renderToStaticMarkup(React.createElement(ReactMarkdown, {
    remarkPlugins: [remarkMath],
    rehypePlugins: [[rehypeRaw as any], [rehypeKatex, {strict: false}]],
    children: md2
})));

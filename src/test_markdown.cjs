const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const ReactMarkdown = require('react-markdown');

const md1 = `17. madde.`;
const md2 = `17\\. madde.`;
const md3 = `17&period; madde.`;

console.log(renderToStaticMarkup(React.createElement(ReactMarkdown, { children: md1 })));
console.log(renderToStaticMarkup(React.createElement(ReactMarkdown, { children: md2 })));
console.log(renderToStaticMarkup(React.createElement(ReactMarkdown, { children: md3 })));

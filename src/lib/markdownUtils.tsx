import React from 'react';

const convertSvgProps = (props: any) => {
  const { node, ...rest } = props;
  const newProps: any = {};
  
  for (const key of Object.keys(rest)) {
    // Convert kebab-case attributes to camelCase for SVG elements (excluding data- and aria-)
    if (key.includes('-') && !key.startsWith('data-') && !key.startsWith('aria-')) {
      const camelKey = key.replace(/-([a-z])/g, (g) => g[1].toUpperCase());
      newProps[camelKey] = rest[key];
    } else {
      newProps[key] = rest[key];
    }
  }
  
  // Custom check for low-cased viewbox from HTML/rehype raw parser
  if (newProps.viewbox !== undefined) {
    newProps.viewBox = newProps.viewbox;
    delete newProps.viewbox;
  }
  
  return newProps;
};

const SvgContext = React.createContext(false);

const SvgElement = ({ tag, node, ...props }: any) => {
  const inSvg = React.useContext(SvgContext);
  if (inSvg) {
    return React.createElement(tag, convertSvgProps(props));
  }
  // Safe HTML element fallback to suppress browser and React unrecognized tag warnings
  const cleanProps = convertSvgProps(props);
  return (
    <span data-svg-fallback={tag} className={cleanProps.className}>
      {cleanProps.children}
    </span>
  );
};

export const safeMarkdownComponents = {
  // Support standard SVG elements and protect namespaces
  svg: ({ node, ...props }: any) => (
    <SvgContext.Provider value={true}>
      <svg {...convertSvgProps(props)} />
    </SvgContext.Provider>
  ),
  rect: (props: any) => <SvgElement tag="rect" {...props} />,
  path: (props: any) => <SvgElement tag="path" {...props} />,
  circle: (props: any) => <SvgElement tag="circle" {...props} />,
  text: (props: any) => <SvgElement tag="text" {...props} />,
  tspan: (props: any) => <SvgElement tag="tspan" {...props} />,
  g: (props: any) => <SvgElement tag="g" {...props} />,
  defs: (props: any) => <SvgElement tag="defs" {...props} />,
  stop: (props: any) => <SvgElement tag="stop" {...props} />,
  marker: (props: any) => <SvgElement tag="marker" {...props} />,
  polygon: (props: any) => <SvgElement tag="polygon" {...props} />,
  polyline: (props: any) => <SvgElement tag="polyline" {...props} />,
  ellipse: (props: any) => <SvgElement tag="ellipse" {...props} />,
  line: (props: any) => <SvgElement tag="line" {...props} />,
  filter: (props: any) => <SvgElement tag="filter" {...props} />,
  
  // Handle case-insensitive parsed tags to native camelCase SVG tags
  lineargradient: (props: any) => <SvgElement tag="linearGradient" {...props} />,
  radialgradient: (props: any) => <SvgElement tag="radialGradient" {...props} />,
  fegaussianblur: (props: any) => <SvgElement tag="feGaussianBlur" {...props} />,
  fecomposite: (props: any) => <SvgElement tag="feComposite" {...props} />,
  feblend: (props: any) => <SvgElement tag="feBlend" {...props} />,
  femerge: (props: any) => <SvgElement tag="feMerge" {...props} />,
  femergenode: (props: any) => <SvgElement tag="feMergeNode" {...props} />,
};

export const inlineMarkdownComponents = {
  ...safeMarkdownComponents,
  p: ({ node, ...props }: any) => <span className="inline" {...props} />
};
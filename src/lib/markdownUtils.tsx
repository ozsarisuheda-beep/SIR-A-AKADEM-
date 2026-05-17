import React from 'react';

export const safeMarkdownComponents = {
  text: ({ node, ...props }: any) => {
    const { 'font-size': fontSize, 'font-family': fontFamily, style, ...rest } = props;
    
    // Create a safe style object
    const safeStyle = { ...style };
    if (fontSize) safeStyle.fontSize = fontSize;
    if (fontFamily) safeStyle.fontFamily = fontFamily;
    
    // Remove invalid React DOM props
    delete rest['font-size'];
    delete rest['font-family'];
    
    return <span style={safeStyle} {...rest} />;
  }
};

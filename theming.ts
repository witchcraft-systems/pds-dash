import { Plugin } from 'vite';
import { Config } from './config';


// Replaces app.css with the contents of the file specified in the
// config file.
export const themePlugin = (): Plugin => {
    const themeFolder = Config.THEME;
    console.log(`Using theme folder: ${themeFolder}`);
    return {
        name: 'theme-generator',
        enforce: 'pre', // Ensure this plugin runs first
        // a deployment's own <head> lines (custom/head.html, for example copied in from an overrides repository
        // at build time, see README): its <title> replaces the default one, everything else goes before </head>
        transformIndexHtml(html) {
            let extra: string;
            try {
                extra = Deno.readTextFileSync(Deno.cwd() + '/custom/head.html');
            } catch {
                return html;
            }
            const title = extra.match(/<title>[\s\S]*?<\/title>/);
            if (title) {
                html = html.replace(/<title>[\s\S]*?<\/title>/, title[0]);
                extra = extra.replace(title[0], '');
            }
            return html.replace('</head>', extra.trimEnd() + '\n  </head>');
        },
        transform(code, id) {
            if (id.endsWith('app.css')) {
                // Read the theme file and replace the contents of app.css with it
                // Needs full path to the file
                const themeCode = Deno.readTextFileSync(Deno.cwd() + '/themes/' + themeFolder + '/theme.css');
                // Replace the contents of app.css with the theme code

                // and add a comment at the top
                const themeComment = `/* Generated from ${themeFolder} */\n`;
                const themeCodeWithComment = themeComment + themeCode;
                // Return the theme code as the new contents of app.css
                return {
                    code: themeCodeWithComment,
                    map: null,
                };
            }
            return null;
        }
    };
};
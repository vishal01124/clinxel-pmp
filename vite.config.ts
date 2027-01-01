import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
const require=createRequire(import.meta.url);
const ocrAssets=()=>{
  const root=dirname(require.resolve('tesseract.js/package.json'));
  const core=dirname(require.resolve('tesseract.js-core/package.json'));
  const eng=dirname(require.resolve('@tesseract.js-data/eng/package.json'));
  return {
    'worker.min.js':join(root,'dist/worker.min.js'),
    'tesseract-core-lstm.wasm.js':join(core,'tesseract-core-lstm.wasm.js'),
    'tesseract-core-simd-lstm.wasm.js':join(core,'tesseract-core-simd-lstm.wasm.js'),
    'eng.traineddata.gz':join(eng,'4.0.0_best_int/eng.traineddata.gz'),
  };
};


export default defineConfig({
  plugins: [react(), {
    name:'local-ocr-assets',
    generateBundle(){
      for(const [name,file] of Object.entries(ocrAssets()))this.emitFile({type:'asset',fileName:'ocr/'+name,source:readFileSync(file)});
    },
    configureServer(server){
      server.middlewares.use('/ocr/',(req,res,next)=>{
        const file=ocrAssets()[String(req.url||'').split('?')[0].replace(/^\//,'') as keyof ReturnType<typeof ocrAssets>];
        if(typeof file!=='string')return next();
        res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':'application/octet-stream');
        res.end(readFileSync(file));
      });
    }
  }],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: true,
      },
    },
  },
});

# -*- coding: utf-8 -*-
"""clip-capturas.py — reconoce QUÉ MUESTRA cada captura de un video (CLIP, en el CPU, sin GPU).
Uso (lo lanza clip-youtube.mjs; se puede probar a mano):
  python -I clip-capturas.py --modelo <herramientas\\modelos\\clip> --hojas hojas.json --textos "[\\"a helicopter\\"]" --salida resultado.json

hojas.json: {"w":320,"h":180,"rows":3,"cols":3,"fps":0.506,"total":124,"stride":1,"archivos":{"0":"M0.jpg","1":"M1.jpg",...}}
  = las hojas de miniaturas (storyboards) de YouTube ya bajadas; cada hoja trae rows*cols capturas seguidas.
Modelo: CLIP ViT-B/32 cuantizado a int8 (Xenova/clip-vit-base-patch32, licencia MIT; ~150 MB). Solo inglés: las frases van en inglés.
Salida: {"frames":[{"i":índice,"t":segundos,"p":0..1,"sim":coseno}], ...}; p = probabilidad de que la captura muestre lo pedido frente a escenas genéricas de juego.
"""
import argparse, json, os, sys, time
import numpy as np
from PIL import Image
import onnxruntime as ort
from tokenizers import Tokenizer

MEAN = np.array([0.48145466, 0.4578275, 0.40821073], dtype=np.float32)
STD = np.array([0.26862954, 0.26130258, 0.27577711], dtype=np.float32)
# escenas genéricas de gameplay: sirven de «fondo» para saber si la captura de verdad muestra lo pedido (no solo «algo de un juego»)
NEGATIVOS = ['a video game screenshot of a city street', 'a video game screenshot of a character walking', 'a video game screenshot of a car driving',
             'a video game screenshot of the sea and a beach', 'a video game menu screen', 'a dark blurry video game screenshot', 'a video game screenshot of a building',
             'a video game screenshot of the sky']


def log(*a):
    print(*a, flush=True)


def sesion(ruta, hilos):
    so = ort.SessionOptions()
    so.intra_op_num_threads = hilos
    so.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    return ort.InferenceSession(ruta, so, providers=['CPUExecutionProvider'])


def texto_emb(modelo, hilos, frases):
    tok = Tokenizer.from_file(os.path.join(modelo, 'tokenizer.json'))
    tok.enable_truncation(max_length=77)
    tok.enable_padding(length=77, pad_id=49407, pad_token='<|endoftext|>')
    s = sesion(os.path.join(modelo, 'onnx', 'text_model_quantized.onnx'), hilos)
    enc = tok.encode_batch(frases)
    ids = np.array([e.ids for e in enc], dtype=np.int64)
    ent = {i.name for i in s.get_inputs()}
    feed = {'input_ids': ids}
    if 'attention_mask' in ent:
        feed['attention_mask'] = np.array([e.attention_mask for e in enc], dtype=np.int64)
    out = s.run(None, feed)
    nombres = [o.name for o in s.get_outputs()]
    e = out[nombres.index('text_embeds')] if 'text_embeds' in nombres else out[0]
    return e / np.linalg.norm(e, axis=1, keepdims=True)


def vistas(img):
    """3 recortes cuadrados (izquierda, centro, derecha) de la captura: CLIP mira un cuadrado y el objeto puede estar a un lado."""
    w, h = img.size
    lado = min(w, h)
    esc = 224 / lado
    img = img.resize((max(224, round(w * esc)), max(224, round(h * esc))), Image.BICUBIC)
    w, h = img.size
    xs = [0, (w - 224) // 2, w - 224] if w > 224 + 8 else [0]
    ys = (h - 224) // 2
    out = []
    for x in xs:
        a = (np.asarray(img.crop((x, ys, x + 224, ys + 224)).convert('RGB'), dtype=np.float32) / 255.0 - MEAN) / STD
        out.append(a.transpose(2, 0, 1))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--modelo', required=True)
    ap.add_argument('--hojas', required=True)
    ap.add_argument('--textos', required=True, help='JSON con una lista de frases en inglés (se toma la mejor)')
    ap.add_argument('--salida', required=True)
    ap.add_argument('--hilos', type=int, default=6)
    a = ap.parse_args()
    t0 = time.time()
    H = json.load(open(a.hojas, encoding='utf-8-sig'))
    try:
        textos = json.loads(a.textos)
    except ValueError:  # también vale «frase uno|frase dos» (PowerShell se come las comillas de un JSON)
        textos = a.textos.strip('[]').split('|')
    textos = [str(t).strip().strip('"') for t in textos if str(t).strip().strip('"')]
    if not textos:
        log('ERROR no hay frase que buscar'); sys.exit(2)
    log('ETAPA Preparando el modelo de reconocimiento')
    emb = texto_emb(a.modelo, a.hilos, textos + NEGATIVOS)
    pos, neg = emb[:len(textos)], emb[len(textos):]
    vis = sesion(os.path.join(a.modelo, 'onnx', 'vision_model_quantized.onnx'), a.hilos)
    ent = vis.get_inputs()[0].name
    nombres = [o.name for o in vis.get_outputs()]
    w, h, rows, cols, fps, total, stride = H['w'], H['h'], H['rows'], H['cols'], H['fps'], H['total'], max(1, H.get('stride', 1))
    per = rows * cols
    arch = {int(k): v for k, v in H['archivos'].items()}
    idxs = [i for i in range(0, total, stride) if (i // per) in arch]
    log(f'ETAPA Mirando {len(idxs)} capturas')
    cache = {}
    res = []
    lote, meta = [], []

    def vaciar():
        if not lote:
            return
        x = np.stack(lote).astype(np.float32)
        o = vis.run(None, {ent: x})
        e = o[nombres.index('image_embeds')] if 'image_embeds' in nombres else o[0]
        e = e / np.linalg.norm(e, axis=1, keepdims=True)
        # por cada captura: el mejor de sus recortes
        k = 0
        for (i, n) in meta:
            ee = e[k:k + n]
            k += n
            sp = ee @ pos.T                      # recortes × frases
            sn = ee @ neg.T
            best = 0.0
            bsim = -1.0
            for r in range(n):
                logits = np.concatenate([sp[r], sn[r]]) * 100.0
                logits -= logits.max()
                pr = np.exp(logits); pr /= pr.sum()
                p = float(pr[:len(textos)].sum())
                if p > best:
                    best = p
                bsim = max(bsim, float(sp[r].max()))
            res.append({'i': i, 't': round(i / fps, 1), 'p': round(best, 4), 'sim': round(bsim, 4)})
        lote.clear(); meta.clear()

    for n, i in enumerate(idxs):
        k, pos_ = divmod(i, per)
        if k not in cache:
            cache = {k: Image.open(os.path.join(os.path.dirname(os.path.abspath(a.hojas)), arch[k])).convert('RGB')}
        r, c = divmod(pos_, cols)
        fr = cache[k].crop((c * w, r * h, c * w + w, r * h + h))
        vs = vistas(fr)
        lote.extend(vs); meta.append((i, len(vs)))
        if len(lote) >= 24:
            vaciar()
            log(f'PROGRESO {n + 1}/{len(idxs)}')
    vaciar()
    log(f'PROGRESO {len(idxs)}/{len(idxs)}')
    res.sort(key=lambda d: d['i'])
    json.dump({'textos': textos, 'fps': fps, 'stride': stride, 'frames': res, 'segundos': round(time.time() - t0, 1)}, open(a.salida, 'w', encoding='utf-8'), ensure_ascii=False)
    log(f'ETAPA Listo en {time.time() - t0:.0f} s')


if __name__ == '__main__':
    main()

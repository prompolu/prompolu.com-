#!/usr/bin/env python3
"""Genere ar/jardin.jpg et ar/jardin-soir.jpg : le jardin flou des vues 3D.

Panoramas equirectangulaires 2048 x 1024, a la fois fond visible et
eclairage (rendu.js en refait une image HDR). Tout est peint par calcul,
aucune photo : ciel, mur de jardin, haie, oliviers, cypres, palmiers,
bougainvilliers, puis flou d'objectif (un disque, en lumiere lineaire),
comme une photo prise a grande ouverture. Le soir : ciel de fin de jour et
petites lampes chaudes. Le soleil est celui de rendu.js.

    python3 ar/jardin.py        # reecrit les deux images (numpy, scipy, Pillow)
"""
import os

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, zoom
from scipy.signal import fftconvolve

W, H = 2048, 1024
PX = W / 360                                    # pixels par degre
SOLEIL = np.array([.55, .72, -.42])
SOLEIL /= np.linalg.norm(SOLEIL)
OEIL = 1.6                                      # hauteur de l'oeil, en metres


def direction(az, el):
    """az : angle de la vue, de +z vers +x (comme camera-orbit), en degres."""
    a, e = np.broadcast_arrays(np.radians(az), np.radians(el))
    return np.stack([np.cos(e) * np.sin(a), np.sin(e), np.cos(e) * np.cos(a)], -1)


def colonne(az):
    """three.js : u = atan2(z, x) / 2pi + 0.5"""
    return ((90 - az) / 360 + .5) % 1 * W


class Jardin:
    def __init__(self, soir):
        self.soir = soir
        self.rng = np.random.default_rng(11)
        el = 90 - (np.arange(H) + .5) * 180 / H
        self.az = 90 - ((np.arange(W) + .5) / W - .5) * 360
        A, self.E = np.meshgrid(self.az, el)
        self.d = direction(A, self.E)
        self.img = np.zeros((H, W, 3))

    # ---------- outils ----------
    def bruit(self, w, h, cx, cy, octaves=5):
        """bruit fractal 0..1, periodique en largeur ; cx, cy : mailles de base"""
        s, a, t = np.zeros((h, w)), 1.0, 0.0
        for _ in range(octaves):
            g = self.rng.random((cy + 1, cx))
            g = np.concatenate([g, g[:, :1]], 1)
            s += a * zoom(g, (h / (cy + 1), w / (cx + 1)), order=1, mode='nearest', grid_mode=True)[:h, :w]
            t += a
            a *= .5
            cx, cy = cx * 2, cy * 2
        return s / t

    def touche(self, x, y, r, col, a=.9):
        """touche ronde a bord doux, avec raccord gauche / droite"""
        R = int(r + 2)
        for X in ((x,) if R < x < W - R else (x, x + W, x - W)):
            x0, x1, y0, y1 = max(0, int(X) - R), min(W, int(X) + R + 1), max(0, int(y) - R), min(H, int(y) + R + 1)
            if x0 >= x1 or y0 >= y1:
                continue
            yy, xx = np.ogrid[y0:y1, x0:x1]
            m = np.clip(r + .5 - np.hypot(xx - X, yy - y), 0, 1)[..., None] * a
            self.img[y0:y1, x0:x1] = self.img[y0:y1, x0:x1] * (1 - m) + col * m

    def lumiere(self, N, vers, w, n):
        """eclairement d'une feuille : soleil, ciel, contre-jour translucide"""
        if self.soir:
            return (.16 + .30 * np.clip(N[:, 1], 0, 1))[:, None] * np.array([.80, .86, 1.10])
        sol = np.clip(N @ SOLEIL, 0, 1) * (.3 + .7 * w)
        dos = max(0., -float(vers @ SOLEIL)) ** 2 * self.rng.random(n) ** 2 * w
        ciel = .13 + .17 * np.clip(N[:, 1] * .5 + .5, 0, 1)
        return ciel[:, None] * np.array([.86, .98, 1.12]) + (1.55 * sol + .55 * dos)[:, None] * np.array([1.12, 1., .72])

    def masse(self, az, el, ra, rh, vert, n, taille):
        """touffe de feuilles, du fond sombre vers la surface eclairee"""
        r = self.rng
        t, q = r.random(n) * 2 * np.pi, np.sqrt(r.random(n)) * r.uniform(.8, 1.12, n)
        u, v = q * np.cos(t), q * np.sin(t)
        w = np.sqrt(np.clip(1 - u * u - v * v, 0, 1)) * r.random(n) ** .5
        vers = -direction(az, 0)
        droite = np.array([vers[2], 0, -vers[0]])
        N = u[:, None] * droite + v[:, None] * np.array([0, 1, 0]) + w[:, None] * vers + r.normal(0, .35, (n, 3))
        N /= np.linalg.norm(N, axis=1)[:, None]
        c = vert * self.lumiere(N, vers, w, n) * r.uniform(.6, 1.4, n)[:, None]
        x, y = colonne(az + u * ra), (90 - (el + v * rh)) / 180 * H
        for i in np.argsort(w):
            self.touche(x[i], y[i], taille * PX * r.uniform(.5, 1.3), c[i], .9)

    # ---------- plantes : D distance, h hauteur, en metres ----------
    def arbre(self, az, D, h, larg, vert, tronc=.35, touffes=16):
        r, m = self.rng, 57.3 / D                # degres par metre
        haut = lambda y: np.degrees(np.arctan2(y - OEIL, D))
        ecorce = np.array([.17, .13, .10]) * (.25 if self.soir else 1.)
        for k in np.linspace(0, h * .6, 40):     # tronc et charpentieres
            for b in (-1, 0, 1):
                self.touche(colonne(az + b * max(0, k - h * tronc) * .5 * m), (90 - haut(k)) / 180 * H, max(.8, .09 * m * PX), ecorce * r.uniform(.6, 1.3))
        for i in range(touffes):
            a, q = r.random() * 2 * np.pi, r.random() ** .5
            y = h * (tronc + (1 - tronc) * (.5 + .42 * q * np.sin(a)))
            self.masse(az + larg * .42 * q * np.cos(a) * m, haut(y), larg * .25 * m * r.uniform(.7, 1.25), h * .17 * m * r.uniform(.7, 1.2),
                       vert * r.uniform(.75, 1.25), 130, .125 * m * r.uniform(.8, 1.2))

    def cypres(self, az, D, h):
        m = 57.3 / D
        for k in np.linspace(.03, .97, 13):
            w = .55 * np.sin(np.pi * min(1, k * .72 + .3)) ** .8
            self.masse(az, np.degrees(np.arctan2(h * k - OEIL, D)), w * m, h * .075 * m, np.array([.085, .14, .065]), 80, .085 * m)

    def palmier(self, az, D, h):
        r, m = self.rng, 57.3 / D
        haut = lambda y: np.degrees(np.arctan2(y - OEIL, D))
        for k in np.linspace(0, h, 70):
            c = np.array([.26, .19, .13]) * (.12 if self.soir else 1.) * (.6 + .5 * ((k * 4) % 1))
            self.touche(colonne(az + .12 * np.sin(k * .5) * m), (90 - haut(k)) / 180 * H, .17 * m * PX, c)
        vers = -direction(az, 0)
        palmes = sorted(((r.uniform(0, 2 * np.pi), np.radians(r.uniform(-25, 78))) for _ in range(40)), key=lambda q: np.sin(q[0]))
        for phi, e0 in palmes:                   # palme : part vers le haut puis retombe
            L, px, py = r.uniform(2.2, 3.1), 0., 0.
            for s in np.linspace(0, 1, 40):
                e = e0 - 1.45 * s
                px, py = px + L / 40 * np.cos(e) * np.cos(phi), py + L / 40 * np.sin(e)
                N = np.array([[np.cos(phi) * .3, .8, np.sin(phi) * .3]]) + r.normal(0, .35, (1, 3))
                c = np.array([.16, .22, .09]) * self.lumiere(N / np.linalg.norm(N), vers, np.ones(1), 1)[0] * r.uniform(.55, 1.4)
                lf = .52 * np.sin(np.pi * min(1, s * .85 + .12)) ** .6
                for k in (-1, 1):                # folioles de part et d'autre
                    for f in (.25, .5, .75, 1.):
                        self.touche(colonne(az + (px + k * lf * f * np.sin(e) * .7) * m), (90 - haut(h + py - lf * f * (.35 + .3 * k * np.cos(e)))) / 180 * H,
                                    max(.5, .032 * m * PX), c, .8)

    # ---------- composition ----------
    def peindre(self):
        r, E = self.rng, self.E
        k = np.clip(E, 0, 90)[..., None] / 90
        if self.soir:
            zen, hor, chaud = np.array([.045, .085, .21]), np.array([.25, .30, .43]), np.array([.85, .42, .20])
            ouest = np.clip(self.d @ np.array([.80, 0, -.60]), 0, 1)[..., None]
            img = hor + (zen - hor) * k ** .42 + chaud * ouest ** 2 * np.exp(-np.clip(E, 0, 90) / 9)[..., None] * .75
            nuage, nc = np.array([.46, .33, .34]), .45
        else:
            zen, hor = np.array([.20, .36, .64]), np.array([.74, .80, .85])
            g = np.clip(self.d @ SOLEIL, 0, 1)[..., None]
            img = hor + (zen - hor) * k ** .55 + np.array([1., .94, .82]) * (.28 * g ** 5 + 1.1 * g ** 70)
            nuage, nc = np.array([1.08, 1.06, 1.03]), .6
        n = self.bruit(W, H, 9, 13)
        c = np.clip((n - .49) * 3.6, 0, 1) * np.clip((E - 1) / 12, 0, 1)
        self.img = img + (nuage - img) * (nc * c[..., None])
        # rideau d'arbres lointain, noye dans la brume
        crete = 2.4 + 5.2 * self.bruit(W, 1, 22, 1, 6)[0]
        brume = (np.array([.075, .10, .125]) if self.soir else np.array([.20, .27, .24])) * (.8 + .5 * self.bruit(W, H, 160, 80, 3))[..., None]
        self.img = np.where((E < crete)[..., None], brume, self.img)

        vert = dict(olive=np.array([.25, .29, .20]), citron=np.array([.13, .235, .07]), haie=np.array([.115, .20, .065]), fleur=np.array([.26, .07, .13] if self.soir else [.60, .075, .24]))
        plan = []
        for a in np.arange(0, 360, 8.):          # ceinture d'arbres, irreguliere
            a += r.uniform(-5, 5)
            q, D = r.random(), r.uniform(15, 27)
            if q < .16: plan.append((D, lambda a=a, D=D, h=r.uniform(6, 9): self.cypres(a, D, h)))
            elif q < .30: plan.append((D, lambda a=a, D=D, h=r.uniform(6, 9.5): self.palmier(a, D, h)))
            else: plan.append((D, lambda a=a, D=D, h=r.uniform(4.2, 8), l=r.uniform(4, 7), v=vert['olive' if q < .62 else 'citron']: self.arbre(a, D, h, l, v)))
        for _, f in sorted(plan, key=lambda p: -p[0]):
            f()

        # mur de jardin en enduit (13 m, 2 m de haut), selon son orientation
        face = np.clip(-(direction(self.az, 0) @ np.array([SOLEIL[0], 0, SOLEIL[2]])), 0, 1)
        grain = gaussian_filter(r.normal(size=(H, W)), (3, 9), mode='wrap')
        grain = (1 + .06 * grain / grain.std())[..., None]
        lum = np.array([.17, .18, .22]) * np.ones((1, W, 1)) if self.soir else (.62 + .62 * face)[None, :, None]
        mur, haut = np.array([.80, .69, .56]) * lum * grain, 1.75
        self.img = np.where((E < haut)[..., None], mur, self.img)
        self.img = np.where(((E < haut + .3) & (E > haut - .12))[..., None], mur * 1.2 + (.005 if self.soir else .04), self.img)
        # arbustes, bougainvilliers sur le mur, haie au pied
        for _ in range(74):
            a, q, h = r.random() * 360, r.random(), r.uniform(1.2, 2.7)
            v = vert['fleur' if q < .17 else 'olive' if q < .4 else 'citron']
            for _ in range(5):
                self.masse(a + r.uniform(-1, 1) * h * 1.7, -5.5 + r.uniform(0, 1) * h * 2.6, h * 1.25, h * 1.0, v * r.uniform(.8, 1.2), 120, .27)
        for a in np.arange(0, 360, 1.3):
            for y in (-13.5, -9.5, -6.2):
                self.masse(a + r.uniform(-.8, .8), y + r.uniform(-.7, .9), 1.7, 2.3, vert['haie'] * r.uniform(.75, 1.25), 100, .30)
        # sol : surtout vu par les reflets
        herbe, clair = ((np.array([.030, .040, .032]), np.array([.060, .062, .075])) if self.soir else
                        (np.array([.150, .190, .082]) * (.8 + .4 * self.bruit(W, H, 60, 60, 4))[..., None], np.array([.40, .375, .32])))
        for a, b, c in ((14, 2.5, herbe), (38, 12, clair)):
            t = np.clip((-E - a) / b, 0, 1)[..., None]
            self.img = self.img * (1 - t) + c * t
        if self.soir:                            # lampes basses et guirlande
            for a in np.arange(0, 360, 16.):
                a += r.uniform(-5, 5)
                self.touche(colonne(a), (90 - r.uniform(-6, -2)) / 180 * H, 2.0, np.array([26., 14., 5.5]) * r.uniform(.5, 1.2), 1)
            for a in np.arange(0, 360, 3.4):
                self.touche(colonne(a), (90 - (3.4 - 1.1 * np.sin(np.radians(a * 9)) ** 2)) / 180 * H, 1.1, np.array([20., 11.5, 4.6]) * r.uniform(.5, 1.1), 1)

    def photo(self, nom):
        """flou d'objectif puis courbe photo, en sRGB"""
        r = .66 * PX
        yy, xx = np.mgrid[-8:9, -8:9]
        k = np.clip(r + .5 - np.hypot(xx, yy), 0, 1)
        k /= k.sum()
        m = 16
        ext = np.concatenate([self.img[:, -m:], self.img, self.img[:, :m]], 1)
        ext = np.concatenate([ext[m:0:-1], ext, ext[-2:-m - 2:-1]], 0)
        img = np.clip(np.stack([fftconvolve(ext[..., c], k, 'same')[m:m + H, m:m + W] for c in range(3)], -1), 0, None)
        img = np.where(img > .7, .7 + .3 * (1 - np.exp(-(img - .7) / .55)), img)      # epaule douce
        # la courbe photo neutre de <model-viewer> assombrit les valeurs basses : on la compense
        bas = img.min(-1, keepdims=True)
        img = np.clip(img + np.where(bas < .04, np.sqrt(np.clip(bas, 0, 1) / 6.25) - bas, .04) * (img.max(-1, keepdims=True) < .7), 0, 1)
        s = np.where(img <= .0031308, img * 12.92, 1.055 * np.clip(img, 1e-6, 1) ** (1 / 2.4) - .055)
        path = os.path.join(os.path.dirname(os.path.abspath(__file__)), nom)
        s = np.clip(s * 255 + self.rng.random(s.shape), 0, 255)                          # trame contre les paliers
        Image.fromarray(s.astype('uint8')).save(path, quality=90 if self.soir else 84, subsampling=0 if self.soir else 2, optimize=True, progressive=True)
        print(path, os.path.getsize(path), 'octets')


def main():
    for soir, nom in ((False, 'jardin.jpg'), (True, 'jardin-soir.jpg')):
        j = Jardin(soir)
        j.peindre()
        j.photo(nom)


if __name__ == '__main__':
    main()

export const JANELA_TEMPORAL_MS = 1100;

export function limitar(valor, minimo, maximo) {
  return Math.max(minimo, Math.min(maximo, valor));
}

export function norma3d(a, b = [0, 0, 0]) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

export function filtrarMaosAtivas(listaMaos3d, larguraQuadro = 480, alturaQuadro = 640, pontosPose = null) {
  if (!Array.isArray(listaMaos3d) || listaMaos3d.length === 0) return [];

  const maiorLado = Math.max(larguraQuadro || 480, alturaQuadro || 640, 1);
  const escalaX = (larguraQuadro || 480) / maiorLado;
  const escalaY = (alturaQuadro || 640) / maiorLado;

  let poseValida = false;
  let narizY = 0;
  let largOmbros = 0.30;
  if (Array.isArray(pontosPose) && pontosPose.length >= 9) {
    const p0 = pontosPose[0];
    const p7 = pontosPose[7];
    const p8 = pontosPose[8];
    if (Array.isArray(p0) && Array.isArray(p7) && Array.isArray(p8)) {
      const ny = Number(p0[1]) * escalaY;
      const oex = Number(p7[0]) * escalaX;
      const oey = Number(p7[1]) * escalaY;
      const odx = Number(p8[0]) * escalaX;
      const ody = Number(p8[1]) * escalaY;
      if (
        Number.isFinite(ny) && Number.isFinite(oex) && Number.isFinite(oey) &&
        Number.isFinite(odx) && Number.isFinite(ody)
      ) {
        narizY = ny;
        largOmbros = Math.max(Math.hypot(oex - odx, oey - ody), 0.12);
        poseValida = true;
      }
    }
  }

  const candidatas = [];
  for (const mao of listaMaos3d) {
    if (!Array.isArray(mao) || mao.length !== 21) continue;
    const rawY = Number(mao[0][1]);
    const pulsoX = Number(mao[0][0]) * escalaX;
    const pulsoY = rawY * escalaY;
    const indY = Number(mao[8][1]) * escalaY;
    if (!Number.isFinite(pulsoX) || !Number.isFinite(pulsoY) || !Number.isFinite(indY)) continue;

    let somaPalma = 0;
    for (const idxBase of [5, 9, 13, 17]) {
      const dx = Number(mao[idxBase][0]) * escalaX - pulsoX;
      const dy = Number(mao[idxBase][1]) * escalaY - pulsoY;
      somaPalma += Math.hypot(dx, dy);
    }
    const escalaMao = (somaPalma / 4.0) / 0.45;
    if (escalaMao < 0.02) continue;

    let py;
    if (poseValida) {
      py = limitar((pulsoY - narizY) / largOmbros, -2.0, 2.5);
      const iy = limitar((indY - narizY) / largOmbros, -2.0, 2.5);
      if (py >= 1.35 && iy >= 1.28 && rawY >= 0.80) continue;
    } else {
      py = limitar((rawY - 0.30) * 2.0, -2.0, 2.5);
    }

    candidatas.push({ mao, py, rawY, escalaMao });
  }

  if (candidatas.length <= 1) {
    return candidatas.map((c) => c.mao);
  }

  candidatas.sort((a, b) => a.rawY - b.rawY);
  const alta = candidatas[0];
  const baixa = candidatas[1];
  const escAlta = Math.max(alta.escalaMao, 0.05);
  const distPulso = Math.hypot(
    (Number(alta.mao[0][0]) - Number(baixa.mao[0][0])) * escalaX,
    (Number(alta.mao[0][1]) - Number(baixa.mao[0][1])) * escalaY
  ) / escAlta;
  const distMeio = Math.hypot(
    (Number(alta.mao[9][0]) - Number(baixa.mao[9][0])) * escalaX,
    (Number(alta.mao[9][1]) - Number(baixa.mao[9][1])) * escalaY
  ) / escAlta;
  const dxInd = (Number(alta.mao[8][0]) - Number(baixa.mao[8][0])) * escalaX;
  const dyInd = (Number(alta.mao[8][1]) - Number(baixa.mao[8][1])) * escalaY;
  const distInd = Math.hypot(dxInd, dyInd) / escAlta;
  const vAx = Number(alta.mao[5][0]) - Number(alta.mao[17][0]);
  const vAy = Number(alta.mao[5][1]) - Number(alta.mao[17][1]);
  const vBx = Number(baixa.mao[5][0]) - Number(baixa.mao[17][0]);
  const vBy = Number(baixa.mao[5][1]) - Number(baixa.mao[17][1]);
  const mesmoLado = vAx * vBx + vAy * vBy > 0;
  if ((distPulso < 0.30 && distMeio < 0.34 && distInd < 0.36 && mesmoLado) || (distPulso < 0.12 && distMeio < 0.16)) {
    return [alta.mao];
  }

  const difPy = baixa.py - alta.py;
  const baixaEmRepouso = (
    (baixa.py >= 1.22 && difPy >= 0.45 && distInd >= 1.10) ||
    (difPy >= 0.65 && distInd >= 1.30) ||
    (baixa.rawY >= 0.84 && difPy >= 0.25 && distInd >= 1.10)
  );
  return baixaEmRepouso ? [alta.mao] : [alta.mao, baixa.mao];
}

export function calcularVetorQuadro(pontosMao3d, larguraQuadro = 480, alturaQuadro = 640, pontosPose = null, outraMao3d = null) {
  if (!Array.isArray(pontosMao3d) || pontosMao3d.length !== 21) return null;

  const maiorLado = Math.max(larguraQuadro || 480, alturaQuadro || 640, 1);
  const escalaX = (larguraQuadro || 480) / maiorLado;
  const escalaY = (alturaQuadro || 640) / maiorLado;

  const mao = [];
  for (let i = 0; i < 21; i += 1) {
    const p = pontosMao3d[i];
    if (!Array.isArray(p) || p.length < 3) return null;
    const x = Number(p[0]) * escalaX;
    const y = Number(p[1]) * escalaY;
    const z = 0;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    mao.push([x, y, z]);
  }

  const pulso = mao[0];
  const pontosRef = [
    [mao[0][0], mao[0][1]],
    [mao[8][0], mao[8][1]],
    [mao[20][0], mao[20][1]],
    [mao[9][0], mao[9][1]],
  ];
  const relativos = mao.map((p) => [p[0] - pulso[0], p[1] - pulso[1], p[2] - pulso[2]]);
  const tamanhoPalma = (
    norma3d(relativos[5]) +
    norma3d(relativos[9]) +
    norma3d(relativos[13]) +
    norma3d(relativos[17])
  ) / 4.0;
  const escalaMao = tamanhoPalma / 0.45;
  if (escalaMao < 0.02) return null;

  const h = relativos.map((p) => [p[0] / escalaMao, p[1] / escalaMao, p[2] / escalaMao]);
  const escRef = Math.max(escalaMao, 0.05);
  const rel2d = relativos.map((p) => [p[0] / escRef, p[1] / escRef]);
  const detPalmaBruto = rel2d[5][0] * rel2d[17][1] - rel2d[5][1] * rel2d[17][0];
  const angPalmaSim = Math.atan2(rel2d[9][1], Math.abs(rel2d[9][0]));
  const absDetPalma = limitar(Math.abs(detPalmaBruto), 0.0, 1.5);
  const polRel = [rel2d[4][0] - rel2d[5][0], rel2d[4][1] - rel2d[5][1]];
  const distPolBaseInd = limitar(Math.hypot(polRel[0], polRel[1]), 0.0, 2.5);

  const detPalma = h[5][0] * h[17][1] - h[5][1] * h[17][0];
  if (detPalma < 0) {
    for (let i = 0; i < 21; i += 1) {
      h[i][0] *= -1;
    }
  }

  const valores = [];
  for (let i = 0; i < 21; i += 1) {
    valores.push(h[i][0], h[i][1], h[i][2]);
  }

  const pontas = [4, 8, 12, 16, 20];
  const bases = [2, 5, 9, 13, 17];
  const cadeias = [
    [1, 2, 3, 4],
    [5, 6, 7, 8],
    [9, 10, 11, 12],
    [13, 14, 15, 16],
    [17, 18, 19, 20],
  ];

  for (const p of pontas) {
    valores.push(norma3d(h[p]));
  }
  for (let i = 0; i < pontas.length; i += 1) {
    valores.push(norma3d(h[pontas[i]], h[bases[i]]));
  }
  for (const [a, b, c, d] of cadeias) {
    const v1 = [h[b][0] - h[a][0], h[b][1] - h[a][1], h[b][2] - h[a][2]];
    const v2 = [h[d][0] - h[c][0], h[d][1] - h[c][1], h[d][2] - h[c][2]];
    const n = norma3d(v1) * norma3d(v2) + 1e-6;
    valores.push((v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2]) / n);
  }
  for (const p of [8, 12, 16, 20]) {
    valores.push(norma3d(h[4], h[p]));
  }
  valores.push(norma3d(h[8], h[12]));
  valores.push(norma3d(h[12], h[16]));
  valores.push(norma3d(h[16], h[20]));
  for (const b of [5, 9, 13]) {
    valores.push(norma3d(h[4], h[b]));
  }

  let poseValida = false;
  if (Array.isArray(pontosPose) && pontosPose.length >= 9) {
    const p0 = pontosPose[0];
    const p7 = pontosPose[7];
    const p8 = pontosPose[8];
    if (Array.isArray(p0) && Array.isArray(p7) && Array.isArray(p8)) {
      const narizX = Number(p0[0]) * escalaX;
      const narizY = Number(p0[1]) * escalaY;
      const ombroEsqX = Number(p7[0]) * escalaX;
      const ombroEsqY = Number(p7[1]) * escalaY;
      const ombroDirX = Number(p8[0]) * escalaX;
      const ombroDirY = Number(p8[1]) * escalaY;
      if (
        Number.isFinite(narizX) && Number.isFinite(narizY) &&
        Number.isFinite(ombroEsqX) && Number.isFinite(ombroEsqY) &&
        Number.isFinite(ombroDirX) && Number.isFinite(ombroDirY)
      ) {
        const largOmbros = Math.max(Math.hypot(ombroEsqX - ombroDirX, ombroEsqY - ombroDirY), 0.12);
        valores.push(
          limitar((pulso[1] - narizY) / largOmbros, -2.0, 2.5),
          limitar((mao[8][1] - narizY) / largOmbros, -2.0, 2.5),
          limitar(Math.abs(pulso[0] - narizX) / largOmbros, 0.0, 2.5),
          1.0
        );
        poseValida = true;
      }
    }
  }
  if (!poseValida) {
    valores.push(
      limitar((Number(pontosMao3d[0][1]) - 0.30) * 2.0, -2.0, 2.5),
      limitar((Number(pontosMao3d[8][1]) - 0.30) * 2.0, -2.0, 2.5),
      limitar(Math.abs(Number(pontosMao3d[0][0]) - 0.50) * 2.5, 0.0, 2.5),
      0.0
    );
  }

  let temOutraMao = 0.0;
  let distPulsos = 4.0;
  let distPontasInd = 4.0;
  let distPontasMed = 4.0;
  let difAlturaPulsos = 0.0;
  let cosPalmas = 0.0;
  let distPolOutraPalma = 4.0;
  let distIndOutraPulso = 4.0;
  let distIndOutraPalma = 4.0;
  let dxPulsosAbs = 4.0;
  let dyPulsosAbs = 4.0;
  let difCurvMaos = 0.0;
  const curvOutra = [0.0, 0.0, 0.0, 0.0, 0.0];
  let dxPulsosSinal = 0.0;

  if (Array.isArray(outraMao3d) && outraMao3d.length === 21) {
    const outra = [];
    let outraValida = true;
    for (let i = 0; i < 21; i += 1) {
      const p = outraMao3d[i];
      if (!Array.isArray(p) || p.length < 2) {
        outraValida = false;
        break;
      }
      const ox = Number(p[0]) * escalaX;
      const oy = Number(p[1]) * escalaY;
      if (!Number.isFinite(ox) || !Number.isFinite(oy)) {
        outraValida = false;
        break;
      }
      outra.push([ox, oy]);
    }
    if (outraValida) {
      temOutraMao = 1.0;
      distPulsos = limitar(Math.hypot(mao[0][0] - outra[0][0], mao[0][1] - outra[0][1]) / escalaMao, 0.0, 4.0);
      distPontasInd = limitar(Math.hypot(mao[8][0] - outra[8][0], mao[8][1] - outra[8][1]) / escalaMao, 0.0, 4.0);
      distPontasMed = limitar(Math.hypot(mao[12][0] - outra[12][0], mao[12][1] - outra[12][1]) / escalaMao, 0.0, 4.0);
      difAlturaPulsos = limitar((outra[0][1] - mao[0][1]) / escalaMao, -3.0, 3.0);
      const dirAX = mao[9][0] - mao[0][0];
      const dirAY = mao[9][1] - mao[0][1];
      const dirBX = outra[9][0] - outra[0][0];
      const dirBY = outra[9][1] - outra[0][1];
      const normaAB = Math.hypot(dirAX, dirAY) * Math.hypot(dirBX, dirBY) + 1e-6;
      cosPalmas = limitar((dirAX * dirBX + dirAY * dirBY) / normaAB, -1.0, 1.0);

      const relO = outra.map((p) => [p[0] - outra[0][0], p[1] - outra[0][1]]);
      const tamO = (
        Math.hypot(relO[5][0], relO[5][1]) +
        Math.hypot(relO[9][0], relO[9][1]) +
        Math.hypot(relO[13][0], relO[13][1]) +
        Math.hypot(relO[17][0], relO[17][1])
      ) / 4.0;
      const escO = Math.max(tamO / 0.45, 0.05);
      const ho = relO.map((p) => [p[0] / escO, p[1] / escO]);
      for (let k = 0; k < cadeias.length; k += 1) {
        const [a, b, c, d] = cadeias[k];
        const v1x = ho[b][0] - ho[a][0];
        const v1y = ho[b][1] - ho[a][1];
        const v2x = ho[d][0] - ho[c][0];
        const v2y = ho[d][1] - ho[c][1];
        const normO = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y) + 1e-6;
        curvOutra[k] = (v1x * v2x + v1y * v2y) / normO;
      }
      const centroPalmaOX = 0.25 * (outra[0][0] + outra[5][0] + outra[9][0] + outra[17][0]);
      const centroPalmaOY = 0.25 * (outra[0][1] + outra[5][1] + outra[9][1] + outra[17][1]);
      distPolOutraPalma = limitar(Math.hypot(mao[4][0] - centroPalmaOX, mao[4][1] - centroPalmaOY) / escRef, 0.0, 4.0);
      distIndOutraPulso = limitar(Math.hypot(mao[8][0] - outra[0][0], mao[8][1] - outra[0][1]) / escRef, 0.0, 4.0);
      distIndOutraPalma = limitar(Math.hypot(mao[8][0] - centroPalmaOX, mao[8][1] - centroPalmaOY) / escRef, 0.0, 4.0);
      dxPulsosAbs = limitar(Math.abs(mao[0][0] - outra[0][0]) / escRef, 0.0, 4.0);
      dyPulsosAbs = limitar(Math.abs(mao[0][1] - outra[0][1]) / escRef, 0.0, 4.0);
      let somaDifCurv = 0;
      for (let k = 0; k < 5; k += 1) {
        somaDifCurv += Math.abs(valores[73 + k] - curvOutra[k]);
      }
      difCurvMaos = somaDifCurv / 5.0;
      dxPulsosSinal = limitar((mao[0][0] - outra[0][0]) / escRef, -4.0, 4.0);
    }
  }

  valores.push(temOutraMao, distPulsos, distPontasInd, distPontasMed, difAlturaPulsos, cosPalmas);

  const extrasQuadro = [
    angPalmaSim,
    absDetPalma,
    distPolBaseInd,
    distPolOutraPalma,
    distIndOutraPulso,
    distIndOutraPalma,
    dxPulsosAbs,
    dyPulsosAbs,
    difCurvMaos,
    curvOutra[0],
    curvOutra[1],
    curvOutra[2],
    curvOutra[3],
    curvOutra[4],
  ];

  return {
    vetor: valores,
    pontosRef,
    centro: [Number(pontosMao3d[0][0]), Number(pontosMao3d[0][1])],
    escalaMao,
    instante: Date.now(),
    extrasQuadro,
    detPalma: detPalmaBruto,
    polRel,
    dxPulsosSinal,
    distIndOutraPulso,
    temOutra: temOutraMao,
  };
}

export function montarVetorTemporal(historico) {
  const atual = historico[historico.length - 1];
  const primeiro = historico[0];
  const escala = Math.max(atual.escalaMao, 0.05);

  let maxAbsDx = 0;
  let maxAmpX = 0;
  let maxAmpY = 0;
  let maxEnergiaX = 0;
  let maxEnergiaY = 0;

  for (let r = 0; r < 4; r += 1) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let energiaRX = 0;
    let energiaRY = 0;

    for (let i = 0; i < historico.length; i += 1) {
      const px = historico[i].pontosRef[r][0];
      const py = historico[i].pontosRef[r][1];
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
      if (i > 0) {
        energiaRX += Math.abs(px - historico[i - 1].pontosRef[r][0]) / escala;
        energiaRY += Math.abs(py - historico[i - 1].pontosRef[r][1]) / escala;
      }
    }

    const absDxR = Math.abs(atual.pontosRef[r][0] - primeiro.pontosRef[r][0]) / escala;
    const ampXR = (maxX - minX) / escala;
    const ampYR = (maxY - minY) / escala;

    if (absDxR > maxAbsDx) maxAbsDx = absDxR;
    if (ampXR > maxAmpX) maxAmpX = ampXR;
    if (ampYR > maxAmpY) maxAmpY = ampYR;
    if (energiaRX > maxEnergiaX) maxEnergiaX = energiaRX;
    if (energiaRY > maxEnergiaY) maxEnergiaY = energiaRY;
  }

  const dyPulso = (atual.pontosRef[0][1] - primeiro.pontosRef[0][1]) / escala;
  const dyBase = (atual.pontosRef[3][1] - primeiro.pontosRef[3][1]) / escala;
  const dyBruto = Math.abs(dyPulso) >= Math.abs(dyBase) ? dyPulso : dyBase;

  const absDx = limitar(maxAbsDx, 0.0, 3.0);
  const dy = limitar(dyBruto, -3.0, 3.0);
  const ampX = limitar(maxAmpX, 0.0, 4.0);
  const ampY = limitar(maxAmpY, 0.0, 4.0);
  const energiaX = Math.min(maxEnergiaX, 4.0);
  const energiaY = Math.min(maxEnergiaY, 4.0);
  const energiaTotal = Math.min(Math.hypot(energiaX, energiaY), 5.0);

  const vetorBase = atual.vetor.slice();
  if (vetorBase.length >= 98 && vetorBase[92] < 0.5 && historico.length >= 2) {
    let recuperou = false;
    const limiteRecente = Math.max(0, historico.length - 3);
    for (let i = historico.length - 2; i >= limiteRecente; i -= 1) {
      const va = historico[i].vetor;
      if (va.length >= 98 && va[92] > 0.5) {
        for (let k = 92; k < 98; k += 1) {
          vetorBase[k] = va[k];
        }
        recuperou = true;
        break;
      }
    }
    if (!recuperou) {
      for (let i = historico.length - 4; i >= 0; i -= 1) {
        const va = historico[i].vetor;
        if (va.length >= 98 && va[92] > 0.5 && (va[94] <= 0.85 || va[93] <= 1.25)) {
          for (let k = 92; k < 98; k += 1) {
            vetorBase[k] = va[k];
          }
          break;
        }
      }
    }
  }

  const deltaDedos = [];
  for (let i = 0; i < 5; i += 1) {
    deltaDedos.push(atual.vetor[63 + i] - primeiro.vetor[63 + i]);
  }

  return vetorBase.concat([absDx, dy, ampX, ampY, energiaX, energiaY, energiaTotal], deltaDedos);
}

export function montarVetorTemporalExpandido(historico) {
  const v110 = montarVetorTemporal(historico);
  const atual = historico[historico.length - 1];
  const exQ = atual.extrasQuadro.slice();

  if (v110[92] > 0.5 && atual.temOutra < 0.5) {
    for (let i = historico.length - 2; i >= 0; i -= 1) {
      if (historico[i].temOutra > 0.5) {
        for (let k = 3; k < 14; k += 1) {
          exQ[k] = historico[i].extrasQuadro[k];
        }
        break;
      }
    }
  }

  let minDet = Infinity;
  let maxDet = -Infinity;
  let energiaPolRel = 0;
  let minPolX = Infinity;
  let maxPolX = -Infinity;
  let minPolY = Infinity;
  let maxPolY = -Infinity;

  for (let i = 0; i < historico.length; i += 1) {
    const item = historico[i];
    if (item.detPalma < minDet) minDet = item.detPalma;
    if (item.detPalma > maxDet) maxDet = item.detPalma;
    const [px, py] = item.polRel;
    if (px < minPolX) minPolX = px;
    if (px > maxPolX) maxPolX = px;
    if (py < minPolY) minPolY = py;
    if (py > maxPolY) maxPolY = py;
    if (i > 0) {
      const ant = historico[i - 1].polRel;
      energiaPolRel += Math.hypot(px - ant[0], py - ant[1]);
    }
  }

  const ampDetPalma = limitar(maxDet - minDet, 0.0, 2.0);
  const flipDetPalma = minDet < -0.03 && maxDet > 0.03 ? 1.0 : 0.0;
  energiaPolRel = Math.min(4.0, energiaPolRel);
  const ampPolRel = Math.min(3.0, Math.hypot(maxPolX - minPolX, maxPolY - minPolY));

  const comOutra = historico.filter((item) => item.temOutra > 0.5);
  let ampDxPulsos = 0.0;
  let cruzouPulsosX = 0.0;
  let energiaIndPulso = 0.0;
  if (comOutra.length >= 2) {
    let minDx = Infinity;
    let maxDx = -Infinity;
    for (let i = 0; i < comOutra.length; i += 1) {
      const dx = comOutra[i].dxPulsosSinal;
      if (dx < minDx) minDx = dx;
      if (dx > maxDx) maxDx = dx;
      if (i > 0) {
        energiaIndPulso += Math.abs(comOutra[i].distIndOutraPulso - comOutra[i - 1].distIndOutraPulso);
      }
    }
    ampDxPulsos = Math.min(4.0, maxDx - minDx);
    cruzouPulsosX = minDx < -0.15 && maxDx > 0.15 ? 1.0 : 0.0;
    energiaIndPulso = Math.min(4.0, energiaIndPulso);
  }

  let minDistPolPalma = exQ[3];
  if (comOutra.length > 0) {
    minDistPolPalma = Infinity;
    for (const item of comOutra) {
      if (item.extrasQuadro[3] < minDistPolPalma) {
        minDistPolPalma = item.extrasQuadro[3];
      }
    }
  }

  return v110.concat(exQ, [
    ampDetPalma,
    flipDetPalma,
    energiaPolRel,
    ampPolRel,
    ampDxPulsos,
    cruzouPulsosX,
    energiaIndPulso,
    minDistPolPalma,
  ]);
}

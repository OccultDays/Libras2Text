import {
  JANELA_TEMPORAL_MS,
  filtrarMaosAtivas,
  calcularVetorQuadro,
  montarVetorTemporal,
  montarVetorTemporalExpandido,
} from './extrator_caracteristicas';

const MAPA_SUBCLASSES = {
  DIA_ROSTO: 'DIA',
  DIA_SOL: 'DIA',
  '2_HORIZ': '2',
  '2_VERT': '2',
};

export function extrairUltimoToken(texto) {
  const limpo = (texto || '').trimEnd();
  if (!limpo) return '';
  if (limpo === 'POR FAVOR' || limpo.endsWith(' POR FAVOR')) {
    return 'POR FAVOR';
  }
  const partes = limpo.split(/\s+/);
  return partes[partes.length - 1] || '';
}

export function anexarTokensAoTexto(textoBase, tokens) {
  let acumulado = textoBase || '';
  let ultimoEraPalavra = false;
  if (acumulado.trim() && !acumulado.endsWith(' ')) {
    const ultimoTok = extrairUltimoToken(acumulado);
    ultimoEraPalavra = ultimoTok.length > 1 || ultimoTok === '2';
  }
  for (const sinal of tokens) {
    if (!sinal) continue;
    const ehPalavra = sinal.length > 1 || sinal === '2';
    if (!acumulado.trim()) {
      acumulado = sinal;
    } else if (acumulado.endsWith(' ')) {
      acumulado += sinal;
    } else if (ehPalavra || ultimoEraPalavra) {
      acumulado += ` ${sinal}`;
    } else {
      acumulado += sinal;
    }
    ultimoEraPalavra = ehPalavra;
  }
  return acumulado;
}

export function avaliarProbabilidadesModelo(modelo, caracteristicas) {
  if (!modelo || !Array.isArray(caracteristicas) || caracteristicas.length !== modelo.quantidade_caracteristicas) {
    return { probs: {}, probNeutro: 1, melhorRotulo: '', melhorProb: 0, entropiaNorm: 1 };
  }

  const contagens = new Array(modelo.rotulos.length).fill(0);
  for (const arvore of modelo.arvores) {
    let no = 0;
    while (arvore.esquerda[no] !== -1) {
      const indice = arvore.caracteristica[no];
      no = caracteristicas[indice] <= arvore.limite[no]
        ? arvore.esquerda[no]
        : arvore.direita[no];
    }
    const folha = arvore.probabilidades[no];
    if (Array.isArray(folha) && folha.length > 0) {
      for (let classe = 0; classe < contagens.length; classe += 1) {
        contagens[classe] += folha[classe];
      }
    }
  }

  const quantidade = modelo.arvores.length || 1;
  const temOutraMao = caracteristicas[92] > 0.5;
  const subgrupos = {};
  let probNeutro = 0;
  let entropia = 0;

  for (let i = 0; i < contagens.length; i += 1) {
    let prob = contagens[i] / quantidade;
    if (prob > 1e-9) {
      entropia -= prob * Math.log(prob);
    }

    const rotuloBruto = modelo.rotulos[i] || '';
    if (rotuloBruto === 'DIA_SOL' && !temOutraMao) {
      prob *= 0.15;
    } else if (rotuloBruto === 'DIA_ROSTO' && temOutraMao) {
      prob *= 0.20;
    } else if ((rotuloBruto === '2_HORIZ' || rotuloBruto === '2_VERT') && temOutraMao) {
      prob *= 0.28;
    } else if (rotuloBruto === 'TEXTO') {
      if (!temOutraMao) {
        prob *= 0.18;
      } else if (
        (caracteristicas[93] > 1.65 && caracteristicas[94] > 1.45) ||
        (caracteristicas.length === 132 && caracteristicas[93] > 1.55 && caracteristicas[131] > 1.30)
      ) {
        prob *= 0.25;
      } else if (caracteristicas[104] < 0.16 && caracteristicas[100] < 0.12 && caracteristicas[101] < 0.12) {
        prob *= 0.40;
      } else if (
        caracteristicas.length === 132 &&
        caracteristicas[120] < -0.15 &&
        caracteristicas[121] < -0.15 &&
        caracteristicas[122] < -0.15
      ) {
        prob *= 0.40;
      } else if (
        caracteristicas.length === 132 &&
        caracteristicas[93] > 1.15 &&
        caracteristicas[94] < 0.60 &&
        Math.abs(caracteristicas[96]) < 0.35 &&
        caracteristicas[118] < 0.22
      ) {
        prob *= 0.35;
      }
    }

    const rotuloExib = MAPA_SUBCLASSES[rotuloBruto] || rotuloBruto;
    if (rotuloExib === 'NEUTRO') {
      probNeutro += prob;
    } else if (rotuloExib) {
      if (!subgrupos[rotuloExib]) subgrupos[rotuloExib] = [];
      subgrupos[rotuloExib].push(prob);
    }
  }

  const probs = {};
  for (const [rotuloExib, lista] of Object.entries(subgrupos)) {
    if (lista.length === 1) {
      probs[rotuloExib] = lista[0];
    } else {
      lista.sort((a, b) => b - a);
      const usarBonusMesmaMao = rotuloExib === '2' && !temOutraMao;
      probs[rotuloExib] = Math.min(1.0, lista[0] + (usarBonusMesmaMao ? 0.12 * lista[1] : 0));
    }
  }

  const entropiaNorm = Math.min(1.0, entropia / Math.log(Math.max(2, contagens.length)));
  let melhorRotulo = '';
  let melhorProb = 0;
  for (const [rotulo, prob] of Object.entries(probs)) {
    if (prob > melhorProb) {
      melhorRotulo = rotulo;
      melhorProb = prob;
    }
  }

  if (probNeutro >= melhorProb) {
    return { probs, probNeutro, melhorRotulo: '', melhorProb: 0, entropiaNorm };
  }
  return { probs, probNeutro, melhorRotulo, melhorProb, entropiaNorm };
}

function decodificarIlhaViterbi(suave, classes) {
  const m = suave.length;
  const qtdClasses = classes.length;
  if (m === 0 || qtdClasses === 0) return [];

  const durMin = classes.map((rot) => (rot.length === 1 && rot !== '2' ? 3 : 5));
  const offset = new Int32Array(qtdClasses);
  let totalEstados = 1;
  for (let c = 0; c < qtdClasses; c += 1) {
    offset[c] = totalEstados;
    totalEstados += durMin[c];
  }

  const priorClasse = 1.0 / qtdClasses;
  const emissaoTrans = new Float64Array(m);
  const emissaoCls = Array.from({ length: m }, () => new Float64Array(qtdClasses));

  for (let t = 0; t < m; t += 1) {
    const item = suave[t];
    const pTransBase = Math.max(
      item.probNeutro * 0.9,
      item.mudouRegime ? 0.36 : 0,
      item.entropia > 0.78 ? 0.28 : priorClasse * 1.6
    );
    let soma = pTransBase;
    for (let c = 0; c < qtdClasses; c += 1) {
      soma += item.dist[classes[c]] || 0;
    }
    emissaoTrans[t] = Math.log(Math.max(1e-6, pTransBase / soma));
    for (let c = 0; c < qtdClasses; c += 1) {
      emissaoCls[t][c] = Math.log(Math.max(1e-6, (item.dist[classes[c]] || 0) / soma));
    }
  }

  const penEntrada = -0.85;
  const penTroca = -1.65;
  const negInf = -1e15;

  let dpAnt = new Float64Array(totalEstados).fill(negInf);
  const backptr = new Int32Array(m * totalEstados);
  dpAnt[0] = emissaoTrans[0];
  for (let c = 0; c < qtdClasses; c += 1) {
    dpAnt[offset[c]] = penEntrada + emissaoCls[0][c];
  }

  for (let t = 1; t < m; t += 1) {
    const dpAtual = new Float64Array(totalEstados).fill(negInf);
    const base = t * totalEstados;

    let melhorBg = dpAnt[0];
    let prevBg = 0;
    for (let c = 0; c < qtdClasses; c += 1) {
      const estMaduro = offset[c] + durMin[c] - 1;
      if (dpAnt[estMaduro] > melhorBg) {
        melhorBg = dpAnt[estMaduro];
        prevBg = estMaduro;
      }
    }
    dpAtual[0] = melhorBg + emissaoTrans[t];
    backptr[base] = prevBg;

    for (let c = 0; c < qtdClasses; c += 1) {
      const off = offset[c];
      const dMax = durMin[c];
      const emC = emissaoCls[t][c];

      let melhorEnt = dpAnt[0] + penEntrada;
      let prevEnt = 0;
      for (let c2 = 0; c2 < qtdClasses; c2 += 1) {
        if (c2 === c) continue;
        const estMad2 = offset[c2] + durMin[c2] - 1;
        const cand = dpAnt[estMad2] + penTroca;
        if (cand > melhorEnt) {
          melhorEnt = cand;
          prevEnt = estMad2;
        }
      }
      dpAtual[off] = melhorEnt + emC;
      backptr[base + off] = prevEnt;

      for (let d = 1; d < dMax - 1; d += 1) {
        dpAtual[off + d] = dpAnt[off + d - 1] + emC;
        backptr[base + off + d] = off + d - 1;
      }

      const deAnt = dpAnt[off + dMax - 2];
      const deLoop = dpAnt[off + dMax - 1];
      if (deLoop >= deAnt) {
        dpAtual[off + dMax - 1] = deLoop + emC;
        backptr[base + off + dMax - 1] = off + dMax - 1;
      } else {
        dpAtual[off + dMax - 1] = deAnt + emC;
        backptr[base + off + dMax - 1] = off + dMax - 2;
      }
    }
    dpAnt = dpAtual;
  }

  let estFim = 0;
  let melhorFim = dpAnt[0];
  for (let c = 0; c < qtdClasses; c += 1) {
    const estMad = offset[c] + durMin[c] - 1;
    if (dpAnt[estMad] > melhorFim) {
      melhorFim = dpAnt[estMad];
      estFim = estMad;
    }
  }

  const caminho = new Int32Array(m);
  caminho[m - 1] = estFim;
  for (let t = m - 1; t >= 1; t -= 1) {
    caminho[t - 1] = backptr[t * totalEstados + caminho[t]];
  }

  const estParaCls = new Int32Array(totalEstados).fill(-1);
  for (let c = 0; c < qtdClasses; c += 1) {
    for (let d = 0; d < durMin[c]; d += 1) {
      estParaCls[offset[c] + d] = c;
    }
  }

  const corteMed = qtdClasses <= 15 ? 0.39 : 0.26;
  const cortePico = qtdClasses <= 15 ? 0.52 : 0.40;
  const saida = [];
  let i = 0;
  while (i < m) {
    const cIdx = estParaCls[caminho[i]];
    if (cIdx === -1) {
      i += 1;
      continue;
    }
    let j = i;
    while (j + 1 < m && estParaCls[caminho[j + 1]] === cIdx) {
      j += 1;
    }
    const cls = classes[cIdx];
    let soma = 0;
    let pico = 0;
    for (let k = i; k <= j; k += 1) {
      const pk = suave[k].dist[cls] || 0;
      soma += pk;
      if (pk > pico) pico = pk;
    }
    const med = soma / (j - i + 1);
    const atingiuCorte = cls === 'TEXTO' ? (med >= 0.38 || pico >= 0.58) : (med >= corteMed || pico >= cortePico);
    if (atingiuCorte) {
      if (saida.length > 0 && saida[saida.length - 1].cls === cls) {
        saida[saida.length - 1].fimTempo = suave[j].tempo;
        saida[saida.length - 1].pico = Math.max(saida[saida.length - 1].pico, pico);
      } else {
        saida.push({ cls, iniTempo: suave[i].tempo, fimTempo: suave[j].tempo, med, pico });
      }
    }
    i = j + 1;
  }
  return saida;
}

function avaliarTrilhaMultiEscala(quadrosTrilha, modelo, usarExpandido, classes) {
  const caracteristicas = usarExpandido
    ? montarVetorTemporalExpandido(quadrosTrilha)
    : montarVetorTemporal(quadrosTrilha);
  const resLonga = avaliarProbabilidadesModelo(modelo, caracteristicas);

  if (quadrosTrilha.length < 5) {
    return { caracteristicas, res: resLonga };
  }

  const tAtual = quadrosTrilha[quadrosTrilha.length - 1].instante;
  let quadrosCurtos = quadrosTrilha.filter((item) => tAtual - item.instante <= 700);
  if (quadrosCurtos.length < 3 || quadrosCurtos.length >= quadrosTrilha.length) {
    quadrosCurtos = quadrosTrilha.slice(-Math.min(5, quadrosTrilha.length - 1));
  }
  if (quadrosCurtos.length < 3 || quadrosCurtos.length >= quadrosTrilha.length) {
    return { caracteristicas, res: resLonga };
  }

  const carCurta = usarExpandido
    ? montarVetorTemporalExpandido(quadrosCurtos)
    : montarVetorTemporal(quadrosCurtos);
  const resCurta = avaliarProbabilidadesModelo(modelo, carCurta);

  const probs = {};
  let melhorRotulo = '';
  let melhorProb = 0;
  for (const k of classes) {
    const p = 0.65 * (resLonga.probs[k] || 0) + 0.35 * (resCurta.probs[k] || 0);
    probs[k] = p;
    if (p > melhorProb) {
      melhorProb = p;
      melhorRotulo = k;
    }
  }
  const probNeutro = 0.65 * resLonga.probNeutro + 0.35 * resCurta.probNeutro;
  const entropiaNorm = 0.65 * resLonga.entropiaNorm + 0.35 * resCurta.entropiaNorm;

  if (!melhorRotulo || probNeutro >= melhorProb) {
    return {
      caracteristicas,
      res: { probs, probNeutro, melhorRotulo: '', melhorProb: 0, entropiaNorm },
    };
  }
  return {
    caracteristicas,
    res: { probs, probNeutro, melhorRotulo, melhorProb, entropiaNorm },
  };
}

export function analisarSequenciaVideo(quadrosGravados, modelo, paradaManual = true) {
  if (!Array.isArray(quadrosGravados) || quadrosGravados.length === 0 || !modelo) {
    return [];
  }

  const tIni = quadrosGravados[0].instante;
  const tFim = quadrosGravados[quadrosGravados.length - 1].instante;
  const durMs = tFim - tIni;
  let margemIni = 0;
  let margemFim = 0;
  if (durMs >= 2200) {
    margemIni = 280;
    margemFim = paradaManual ? 320 : 80;
  } else if (durMs >= 1100) {
    margemIni = 120;
    margemFim = paradaManual ? 150 : 40;
  }

  let recorte = quadrosGravados.filter((q) => q.instante >= tIni + margemIni && q.instante <= tFim - margemFim);
  if (recorte.length === 0) {
    recorte = quadrosGravados;
  }

  const conjuntoClasses = new Set();
  for (const r of modelo.rotulos) {
    const ex = MAPA_SUBCLASSES[r] || r;
    if (ex && ex !== 'NEUTRO') conjuntoClasses.add(ex);
  }
  const classes = Array.from(conjuntoClasses);
  const qtdClasses = classes.length;
  if (qtdClasses === 0) return [];

  let trilhas = [];
  let falhasMao = 0;
  let regimeMaos = 0;
  let contagemNovoRegime = 0;
  const usarExpandido = modelo.quantidade_caracteristicas === 132;
  const passos = [];

  for (const q of recorte) {
    const tempoSeg = q.instante / 1000;
    const larg = q.larg || 360;
    const alt = q.alt || 480;
    const listaMaos3d = filtrarMaosAtivas(q.maosBrutas, larg, alt, q.pontosPose);

    const quadrosMaos = [];
    for (let idx = 0; idx < listaMaos3d.length; idx += 1) {
      const outraMao3d = listaMaos3d.length === 2 ? listaMaos3d[1 - idx] : null;
      const qm = calcularVetorQuadro(listaMaos3d[idx], larg, alt, q.pontosPose, outraMao3d);
      if (qm) {
        qm.instante = q.instante;
        quadrosMaos.push(qm);
      }
    }

    if (quadrosMaos.length === 0) {
      falhasMao += 1;
      if (falhasMao >= 2) {
        trilhas = [];
        regimeMaos = 0;
        contagemNovoRegime = 0;
      }
      passos.push({ ativo: false, semMao: true, tempo: tempoSeg });
      continue;
    }

    falhasMao = 0;
    const nMaos = quadrosMaos.length;
    let mudouRegime = false;
    if (regimeMaos === 0) {
      regimeMaos = nMaos;
      contagemNovoRegime = 0;
    } else if (nMaos !== regimeMaos) {
      contagemNovoRegime += 1;
      if (contagemNovoRegime >= 2) {
        regimeMaos = nMaos;
        contagemNovoRegime = 0;
        mudouRegime = true;
      }
    } else {
      contagemNovoRegime = 0;
    }

    trilhas = trilhas.filter((t) => q.instante - t.ultimoInstante <= JANELA_TEMPORAL_MS);
    const limiteDist = nMaos === 1 && trilhas.length === 1 ? 0.85 : 0.65;
    const pares = [];

    for (let iq = 0; iq < nMaos; iq += 1) {
      for (let it = 0; it < trilhas.length; it += 1) {
        const dist = Math.hypot(
          quadrosMaos[iq].centro[0] - trilhas[it].centro[0],
          quadrosMaos[iq].centro[1] - trilhas[it].centro[1]
        );
        if (dist <= limiteDist) pares.push([dist, iq, it]);
      }
    }
    pares.sort((a, b) => a[0] - b[0]);

    const usadosQ = new Set();
    const usadosT = new Set();
    const trilhasAtivas = [];

    for (const [, iq, it] of pares) {
      if (usadosQ.has(iq) || usadosT.has(it)) continue;
      usadosQ.add(iq);
      usadosT.add(it);
      const qm = quadrosMaos[iq];
      const trilha = trilhas[it];
      while (trilha.quadros.length > 0 && qm.instante - trilha.quadros[0].instante > JANELA_TEMPORAL_MS) {
        trilha.quadros.shift();
      }
      if (trilha.quadros.length >= 2 && qm.instante - trilha.quadros[trilha.quadros.length - 2].instante < 110) {
        trilha.quadros[trilha.quadros.length - 1] = qm;
      } else {
        trilha.quadros.push(qm);
        if (trilha.quadros.length > 9) trilha.quadros.shift();
      }
      trilha.centro = qm.centro;
      trilha.ultimoInstante = qm.instante;
      trilhasAtivas.push(trilha);
    }

    for (let iq = 0; iq < nMaos; iq += 1) {
      if (usadosQ.has(iq)) continue;
      const qm = quadrosMaos[iq];
      const nova = { centro: qm.centro, ultimoInstante: qm.instante, quadros: [qm] };
      trilhas.push(nova);
      trilhasAtivas.push(nova);
    }

    trilhas.sort((a, b) => b.ultimoInstante - a.ultimoInstante);
    trilhas = trilhas.slice(0, 2);

    // Poda quadros antigos na mudanca sustentada entre 1 e 2 maos para evitar vetores hibridos de coarticulacao
    if (mudouRegime) {
      for (const t of trilhasAtivas) {
        if (regimeMaos === 1) {
          const soUma = t.quadros.filter((item) => item.temOutra < 0.5);
          t.quadros = soUma.length > 0 ? soUma.slice(-2) : t.quadros.slice(-1);
        } else {
          const comDuas = t.quadros.filter((item) => item.temOutra > 0.5);
          t.quadros = comDuas.length > 0 ? comDuas.slice(-2) : t.quadros.slice(-2);
        }
      }
    }

    const menorY = Math.min(...trilhasAtivas.map((t) => t.centro[1]));
    const maiorY = Math.max(...trilhasAtivas.map((t) => t.centro[1]));

    const avaliacoes = trilhasAtivas.map((trilha) => {
      const { caracteristicas, res } = avaliarTrilhaMultiEscala(trilha.quadros, modelo, usarExpandido, classes);
      const emMov = caracteristicas[104] >= 0.28 || Math.max(caracteristicas[100], caracteristicas[101]) >= 0.24;
      const maoBaixaParada = caracteristicas[88] >= 1.32 || (caracteristicas[88] >= 1.14 && caracteristicas[104] < 0.20);
      let prioridade = res.melhorProb;
      if (trilhasAtivas.length > 1) {
        if (maiorY - menorY > 0.14 && trilha.centro[1] <= menorY + 0.02) prioridade += 0.08;
        if (usarExpandido && caracteristicas[118] > 0.25 && maiorY - menorY > 0.10 && trilha.centro[1] <= menorY + 0.02) {
          prioridade += 0.08;
        }
        if (emMov) prioridade += 0.14;
      }
      return {
        probs: res.probs,
        probNeutro: res.probNeutro,
        melhorRotulo: res.melhorRotulo,
        melhorProb: res.melhorProb,
        entropiaNorm: res.entropiaNorm,
        prioridade,
        quadros: trilha.quadros.length,
        maoBaixaParada,
      };
    });

    const ativasValidas = avaliacoes.filter((a) => !a.maoBaixaParada);
    if (ativasValidas.length === 0) {
      passos.push({ ativo: false, semMao: false, tempo: tempoSeg });
      continue;
    }

    let probsFinais = {};
    let melhorRotuloFinal = '';
    let melhorProbFinal = 0;
    let probNeutroFinal = 0;
    let entropiaFinal = 1;
    let bufFinal = 1;

    if (
      ativasValidas.length === 2 &&
      ativasValidas[0].melhorRotulo &&
      ativasValidas[0].melhorRotulo === ativasValidas[1].melhorRotulo
    ) {
      const p0 = ativasValidas[0].probs;
      const p1 = ativasValidas[1].probs;
      for (const chave of classes) {
        const media = 0.5 * ((p0[chave] || 0) + (p1[chave] || 0));
        probsFinais[chave] = media;
        if (media > melhorProbFinal) {
          melhorProbFinal = media;
          melhorRotuloFinal = chave;
        }
      }
      probNeutroFinal = 0.5 * (ativasValidas[0].probNeutro + ativasValidas[1].probNeutro);
      entropiaFinal = 0.5 * (ativasValidas[0].entropiaNorm + ativasValidas[1].entropiaNorm);
      bufFinal = Math.max(ativasValidas[0].quadros, ativasValidas[1].quadros);
    } else {
      ativasValidas.sort((a, b) => b.prioridade - a.prioridade);
      const esc = ativasValidas[0];
      probsFinais = esc.probs;
      melhorRotuloFinal = esc.melhorRotulo;
      melhorProbFinal = esc.melhorProb;
      probNeutroFinal = esc.probNeutro;
      entropiaFinal = esc.entropiaNorm;
      bufFinal = esc.quadros;
    }

    if (!melhorRotuloFinal || probNeutroFinal >= melhorProbFinal) {
      passos.push({ ativo: false, semMao: false, tempo: tempoSeg });
    } else {
      passos.push({
        ativo: true,
        semMao: false,
        tempo: tempoSeg,
        probs: probsFinais,
        probNeutro: probNeutroFinal,
        entropia: entropiaFinal,
        buf: bufFinal,
        mudouRegime,
      });
    }
  }

  const ilhas = [];
  let ilhaAtual = [];
  let inativosSeguidos = 0;
  for (let idxPasso = 0; idxPasso < passos.length; idxPasso += 1) {
    const passo = passos[idxPasso];
    if (passo.ativo) {
      inativosSeguidos = 0;
      ilhaAtual.push({ ...passo, idxPasso });
    } else {
      inativosSeguidos += 1;
      if (inativosSeguidos >= 3 && ilhaAtual.length > 0) {
        ilhas.push(ilhaAtual);
        ilhaAtual = [];
      }
    }
  }
  if (ilhaAtual.length > 0) {
    ilhas.push(ilhaAtual);
  }

  const pesosK = [0.14, 0.23, 0.26, 0.23, 0.14];
  const eventosBrutos = [];

  for (const ilha of ilhas) {
    const n = ilha.length;
    if (n < 3) continue;

    let nucleo = ilha;
    if (n >= 7) {
      const veioDeSemMao = ilha[0].idxPasso >= 3 && passos[ilha[0].idxPasso - 1] && passos[ilha[0].idxPasso - 1].semMao;
      const maxCorteIni = veioDeSemMao && n >= 25 ? 5 : (n >= 25 ? 3 : 2);
      const corteI = Math.min(maxCorteIni, Math.floor(n * 0.12));
      const corteF = Math.min(2, Math.floor(n * 0.12));
      const fatiado = ilha.slice(corteI, n - corteF);
      if (fatiado.length > 0) nucleo = fatiado;
    }

    const m = nucleo.length;
    const suave = [];
    for (let i = 0; i < m; i += 1) {
      const dist = {};
      for (const k of classes) dist[k] = 0;
      let somaPesos = 0;
      for (let dIdx = 0; dIdx < pesosK.length; dIdx += 1) {
        const j = i + (dIdx - 2);
        if (j >= 0 && j < m) {
          const w = pesosK[dIdx] * Math.min(1.0, nucleo[j].buf / 3.0);
          somaPesos += w;
          for (const k of classes) {
            dist[k] += (nucleo[j].probs[k] || 0) * w;
          }
        }
      }
      for (const k of classes) {
        dist[k] = somaPesos > 0 ? dist[k] / somaPesos : 0;
      }
      suave.push({
        tempo: nucleo[i].tempo,
        idxPasso: nucleo[i].idxPasso,
        probNeutro: nucleo[i].probNeutro,
        entropia: nucleo[i].entropia,
        mudouRegime: nucleo[i].mudouRegime,
        dist,
      });
    }

    const massa = {};
    const maxP = {};
    for (const s of suave) {
      for (const k of classes) {
        const val = s.dist[k] || 0;
        massa[k] = (massa[k] || 0) + val;
        if (val > (maxP[k] || 0)) maxP[k] = val;
      }
    }

    let melhorIlha = '';
    let massaMelhor = 0;
    for (const [k, val] of Object.entries(massa)) {
      if (val > massaMelhor) {
        massaMelhor = val;
        melhorIlha = k;
      }
    }

    const durIlha = m >= 2 ? nucleo[m - 1].tempo - nucleo[0].tempo : 0.15;
    if (durIlha <= 2.4 || (m <= 20 && massaMelhor / m >= 0.40)) {
      const ehCurtaMulti = ilhas.length >= 2 && m <= 4;
      const corteMinMedia = ehCurtaMulti ? (qtdClasses <= 15 ? 0.34 : 0.26) : 0.22;
      const corteMinPico = ehCurtaMulti ? (qtdClasses <= 15 ? 0.46 : 0.40) : 0.38;
      const passouCurto = melhorIlha === 'TEXTO'
        ? (massaMelhor / m >= 0.38 || (maxP[melhorIlha] || 0) >= 0.58)
        : (massaMelhor / m >= corteMinMedia || (maxP[melhorIlha] || 0) >= corteMinPico);
      if (melhorIlha && passouCurto) {
        eventosBrutos.push({
          cls: melhorIlha,
          iniPasso: nucleo[0].idxPasso,
          fimPasso: nucleo[m - 1].idxPasso,
          iniTempo: nucleo[0].tempo,
          fimTempo: nucleo[m - 1].tempo,
          iniPassoBruto: ilha[0].idxPasso,
          fimPassoBruto: ilha[n - 1].idxPasso,
          iniTempoBruto: ilha[0].tempo,
          fimTempoBruto: ilha[n - 1].tempo,
          med: massaMelhor / m,
        });
      }
      continue;
    }

    const decodificados = decodificarIlhaViterbi(suave, classes);
    const passouFallback = melhorIlha === 'TEXTO'
      ? (massaMelhor / m >= 0.38 || (maxP[melhorIlha] || 0) >= 0.58)
      : (massaMelhor / m >= 0.26 || (maxP[melhorIlha] || 0) >= 0.44);
    if (decodificados.length === 0 && melhorIlha && passouFallback) {
      eventosBrutos.push({
        cls: melhorIlha,
        iniPasso: nucleo[0].idxPasso,
        fimPasso: nucleo[m - 1].idxPasso,
        iniTempo: nucleo[0].tempo,
        fimTempo: nucleo[m - 1].tempo,
        iniPassoBruto: ilha[0].idxPasso,
        fimPassoBruto: ilha[n - 1].idxPasso,
        iniTempoBruto: ilha[0].tempo,
        fimTempoBruto: ilha[n - 1].tempo,
        med: massaMelhor / m,
      });
    } else {
      for (let idxD = 0; idxD < decodificados.length; idxD += 1) {
        const d = decodificados[idxD];
        const pIni = suave.find((s) => s.tempo >= d.iniTempo) || suave[0];
        const pFim = suave.slice().reverse().find((s) => s.tempo <= d.fimTempo) || suave[m - 1];
        eventosBrutos.push({
          cls: d.cls,
          iniPasso: pIni.idxPasso,
          fimPasso: pFim.idxPasso,
          iniTempo: d.iniTempo,
          fimTempo: d.fimTempo,
          iniPassoBruto: idxD === 0 ? ilha[0].idxPasso : pIni.idxPasso,
          fimPassoBruto: idxD === decodificados.length - 1 ? ilha[n - 1].idxPasso : pFim.idxPasso,
          iniTempoBruto: idxD === 0 ? ilha[0].tempo : d.iniTempo,
          fimTempoBruto: idxD === decodificados.length - 1 ? ilha[n - 1].tempo : d.fimTempo,
          med: d.med,
        });
      }
    }
  }

  const eventosFiltrados = eventosBrutos.filter((ev, idxEv) => {
    const prox = eventosBrutos[idxEv + 1];
    if (
      ev.cls === '2' &&
      ev.fimPasso - ev.iniPasso + 1 <= 6 &&
      (ev.med || 0) < 0.65 &&
      prox &&
      (prox.cls === 'TRADUZIR' || prox.cls === 'INOVACAO') &&
      prox.iniTempo - ev.fimTempo <= 0.85
    ) {
      return false;
    }
    return true;
  });

  const tokensFinais = [];
  for (const ev of eventosFiltrados) {
    if (tokensFinais.length > 0 && tokensFinais[tokensFinais.length - 1].cls === ev.cls) {
      const ant = tokensFinais[tokensFinais.length - 1];
      const gapSeg = ev.iniTempoBruto - ant.fimTempoBruto;
      let quadrosSemMao = 0;
      for (let k = ant.fimPassoBruto + 1; k < ev.iniPassoBruto; k += 1) {
        if (passos[k] && passos[k].semMao) quadrosSemMao += 1;
      }
      const ehLetra = ev.cls.length === 1 && ev.cls !== '2';
      const pausaIntencional = ehLetra
        ? (quadrosSemMao >= 5 || gapSeg >= 0.55)
        : (quadrosSemMao >= 7);
      if (!pausaIntencional) {
        ant.fimPasso = ev.fimPasso;
        ant.fimTempo = ev.fimTempo;
        ant.fimPassoBruto = ev.fimPassoBruto;
        ant.fimTempoBruto = ev.fimTempoBruto;
        continue;
      }
    }
    tokensFinais.push({ ...ev });
  }

  return tokensFinais.map((t) => t.cls);
}

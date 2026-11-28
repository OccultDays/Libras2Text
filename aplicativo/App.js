import React, { useState, useEffect, useRef, useCallback, memo } from 'react';
import { StyleSheet, Text, View, TouchableOpacity, ScrollView } from 'react-native';
import { useCameraPermissions } from 'expo-camera';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import LibrasNativeCamera from './modules/libras-native';
import { analisarSequenciaVideo, anexarTokensAoTexto } from './src/decodificador_sequencia';
import modeloLocal from './assets/modelo_libras_mobile.json';
import modeloExpandido from './assets/modelo_apresentacao_mobile.json';

const LIMITE_VIDEO_MS = 30000;

const SecaoCamera = memo(function SecaoCamera({
  permissaoConcedida,
  tipoCamera,
  gravandoVideo,
  aoCameraPronta,
  aoErroCamera,
  aoAtualizarTempo,
  aoVideoGravado,
}) {
  return (
    <View style={estilos.areaCamera}>
      {LibrasNativeCamera ? (
        <LibrasNativeCamera
          style={estilos.camera}
          active={permissaoConcedida}
          tracking={permissaoConcedida}
          facing={tipoCamera}
          gravando={gravandoVideo}
          onCameraReady={aoCameraPronta}
          onCameraError={aoErroCamera}
          onLandmarks={aoAtualizarTempo}
          onVideoGravado={aoVideoGravado}
        />
      ) : (
        <View style={estilos.centralizado}>
          <Text style={estilos.textoPadrao}>Modulo de camera nativo indisponivel.</Text>
        </View>
      )}
    </View>
  );
});

function AplicativoPrincipal() {
  const [permissao, pedirPermissao] = useCameraPermissions();
  const [tipoCamera, setTipoCamera] = useState('front');
  const [cameraPronta, setCameraPronta] = useState(false);
  const [tempoInferencia, setTempoInferencia] = useState(0);
  const [textoCompleto, setTextoCompleto] = useState('');
  const [vocabularioAtivo, setVocabularioAtivo] = useState('padrao');
  const [gravandoVideo, setGravandoVideo] = useState(false);
  const [analisandoVideo, setAnalisandoVideo] = useState(false);
  const [tempoGravadoSeg, setTempoGravadoSeg] = useState(0);
  const [statusCurto, setStatusCurto] = useState('Pronto');

  const gravandoVideoRef = useRef(false);
  const analisandoVideoRef = useRef(false);
  const paradaManualRef = useRef(true);
  const inicioGravacaoMsRef = useRef(0);
  const vocabularioAtivoRef = useRef('padrao');
  const textoCompletoRef = useRef('');
  const trocandoCameraRef = useRef(false);
  const ultimoTempoUiRef = useRef(0);
  const timerGravacaoRef = useRef(null);
  const timerAnaliseRef = useRef(null);
  const timerSegurancaAnaliseRef = useRef(null);
  const timerCameraRef = useRef(null);

  useEffect(() => {
    return () => {
      if (timerGravacaoRef.current) clearInterval(timerGravacaoRef.current);
      if (timerAnaliseRef.current) clearTimeout(timerAnaliseRef.current);
      if (timerSegurancaAnaliseRef.current) clearTimeout(timerSegurancaAnaliseRef.current);
      if (timerCameraRef.current) clearTimeout(timerCameraRef.current);
    };
  }, []);

  const atualizarTextoCompleto = useCallback((novoTexto) => {
    textoCompletoRef.current = novoTexto;
    setTextoCompleto(novoTexto);
  }, []);

  const aoCameraPronta = useCallback(() => {
    setCameraPronta(true);
    trocandoCameraRef.current = false;
  }, []);

  const aoErroCamera = useCallback(() => {
    setStatusCurto('Erro na camera');
  }, []);

  const aoAtualizarTempo = useCallback((evento) => {
    if (gravandoVideoRef.current) return;
    const tempoRastreamento = evento?.nativeEvent?.tempo_ms;
    if (typeof tempoRastreamento !== 'number') return;
    const agora = Date.now();
    if (agora - ultimoTempoUiRef.current < 500) return;
    ultimoTempoUiRef.current = agora;
    const valorMs = Math.round(tempoRastreamento);
    setTempoInferencia((atual) => (Math.abs(atual - valorMs) < 2 ? atual : valorMs));
  }, []);

  const solicitarParadaGravacao = useCallback((paradaManual = true) => {
    if (!gravandoVideoRef.current) return;
    if (timerGravacaoRef.current) {
      clearInterval(timerGravacaoRef.current);
      timerGravacaoRef.current = null;
    }

    paradaManualRef.current = paradaManual;
    gravandoVideoRef.current = false;
    analisandoVideoRef.current = true;
    setGravandoVideo(false);
    setAnalisandoVideo(true);
    setStatusCurto('Analisando...');

    if (timerSegurancaAnaliseRef.current) clearTimeout(timerSegurancaAnaliseRef.current);
    timerSegurancaAnaliseRef.current = setTimeout(() => {
      timerSegurancaAnaliseRef.current = null;
      if (analisandoVideoRef.current) {
        analisandoVideoRef.current = false;
        setAnalisandoVideo(false);
        setStatusCurto('Tempo limite');
      }
    }, 5000);
  }, []);

  const aoVideoGravado = useCallback((evento) => {
    if (timerSegurancaAnaliseRef.current) {
      clearTimeout(timerSegurancaAnaliseRef.current);
      timerSegurancaAnaliseRef.current = null;
    }

    const quadrosJson = evento?.nativeEvent?.quadros_json || '[]';
    const modeloAtivo = vocabularioAtivoRef.current === 'expandido' ? modeloExpandido : modeloLocal;

    if (timerAnaliseRef.current) clearTimeout(timerAnaliseRef.current);
    timerAnaliseRef.current = setTimeout(() => {
      timerAnaliseRef.current = null;
      try {
        const inicioAnalise = Date.now();
        const quadrosParaAnalise = JSON.parse(quadrosJson);
        const tokens = analisarSequenciaVideo(quadrosParaAnalise, modeloAtivo, paradaManualRef.current);
        const tempoAnaliseMs = Date.now() - inicioAnalise;

        if (tokens.length > 0) {
          const novoTexto = anexarTokensAoTexto(textoCompletoRef.current, tokens);
          atualizarTextoCompleto(novoTexto);
          const rotuloSinal = tokens.length === 1 ? 'sinal' : 'sinais';
          setStatusCurto(`${tokens.length} ${rotuloSinal} (${tempoAnaliseMs} ms)`);
        } else {
          setStatusCurto('Nenhum sinal claro');
        }
      } catch (_erro) {
        setStatusCurto('Erro ao processar');
      } finally {
        analisandoVideoRef.current = false;
        setAnalisandoVideo(false);
      }
    }, 20);
  }, [atualizarTextoCompleto]);

  function alternarVocabulario() {
    if (gravandoVideoRef.current || analisandoVideoRef.current) return;
    const proximo = vocabularioAtivoRef.current === 'padrao' ? 'expandido' : 'padrao';
    vocabularioAtivoRef.current = proximo;
    setVocabularioAtivo(proximo);
    setStatusCurto(proximo === 'expandido' ? 'Expandido' : 'Padrao');
  }

  function apagarUltimo() {
    if (gravandoVideoRef.current || analisandoVideoRef.current) return;
    const anterior = textoCompletoRef.current;
    let novoTexto = '';
    if (anterior) {
      const texto = anterior.trimEnd();
      const ultimoEspaco = texto.lastIndexOf(' ');
      if (ultimoEspaco !== -1) {
        novoTexto = texto.substring(0, ultimoEspaco);
      }
    }
    atualizarTextoCompleto(novoTexto);
  }

  function iniciarGravacaoVideo() {
    if (gravandoVideoRef.current || analisandoVideoRef.current || !cameraPronta) return;
    if (timerGravacaoRef.current) clearInterval(timerGravacaoRef.current);
    if (timerAnaliseRef.current) clearTimeout(timerAnaliseRef.current);
    if (timerSegurancaAnaliseRef.current) clearTimeout(timerSegurancaAnaliseRef.current);

    paradaManualRef.current = true;
    inicioGravacaoMsRef.current = Date.now();
    gravandoVideoRef.current = true;
    setGravandoVideo(true);
    setTempoGravadoSeg(0);
    setStatusCurto('Gravando...');

    timerGravacaoRef.current = setInterval(() => {
      const decorridoMs = Date.now() - inicioGravacaoMsRef.current;
      const segInteiro = Math.min(30, Math.floor(decorridoMs / 1000));
      setTempoGravadoSeg((atual) => (atual === segInteiro ? atual : segInteiro));
      if (decorridoMs >= LIMITE_VIDEO_MS) {
        solicitarParadaGravacao(false);
      }
    }, 250);
  }

  function alternarCamera() {
    if (trocandoCameraRef.current || gravandoVideoRef.current || analisandoVideoRef.current) return;
    trocandoCameraRef.current = true;
    setCameraPronta(false);
    setTipoCamera((atual) => (atual === 'front' ? 'back' : 'front'));

    if (timerCameraRef.current) clearTimeout(timerCameraRef.current);
    timerCameraRef.current = setTimeout(() => {
      trocandoCameraRef.current = false;
    }, 400);
  }

  function limparTexto() {
    if (gravandoVideoRef.current || analisandoVideoRef.current) return;
    atualizarTextoCompleto('');
    setStatusCurto('Pronto');
  }

  function adicionarEspaco() {
    if (gravandoVideoRef.current || analisandoVideoRef.current) return;
    atualizarTextoCompleto(`${textoCompletoRef.current} `);
  }

  if (!permissao) {
    return (
      <SafeAreaView style={estilos.telaCheia}>
        <View style={estilos.centralizado}>
          <Text style={estilos.textoPadrao}>Carregando permissoes...</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!permissao.granted) {
    return (
      <SafeAreaView style={estilos.telaCheia}>
        <View style={estilos.centralizado}>
          <Text style={estilos.tituloPermissao}>Permissao da Camera</Text>
          <Text style={estilos.descricao}>O aplicativo precisa de acesso a camera para reconhecer Libras.</Text>
          <TouchableOpacity style={estilos.botaoDestaque} onPress={pedirPermissao}>
            <Text style={estilos.textoBotaoDestaque}>Permitir Acesso</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={estilos.telaCheia}>
      <ScrollView contentContainerStyle={estilos.conteudoScroll}>
        <View style={estilos.cabecalho}>
          <View style={estilos.linhaCabecalho}>
            <Text style={estilos.titulo}>Libras2Text</Text>
            <TouchableOpacity
              onPress={alternarVocabulario}
              activeOpacity={0.6}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              disabled={gravandoVideo || analisandoVideo}
            >
              <Text style={estilos.rotuloStatus}>
                Vocabulario: {vocabularioAtivo === 'expandido' ? 'Expandido' : 'Padrao'}
              </Text>
            </TouchableOpacity>
          </View>
          <View style={estilos.linhaStatus}>
            <Text style={estilos.rotuloStatus}>
              {gravandoVideo
                ? `Gravando: ${tempoGravadoSeg}s / 30s`
                : `Ate 30s por video | ${tempoInferencia} ms`}
            </Text>
            <Text style={estilos.rotuloStatus}>
              Camera: {cameraPronta ? (tipoCamera === 'front' ? 'Frontal' : 'Traseira') : 'Iniciando...'}
            </Text>
          </View>
        </View>

        <SecaoCamera
          permissaoConcedida={permissao.granted}
          tipoCamera={tipoCamera}
          gravandoVideo={gravandoVideo}
          aoCameraPronta={aoCameraPronta}
          aoErroCamera={aoErroCamera}
          aoAtualizarTempo={aoAtualizarTempo}
          aoVideoGravado={aoVideoGravado}
        />

        <View style={estilos.painelResultado}>
          <View style={estilos.cabecalhoResultado}>
            <Text style={estilos.rotuloPainel}>Texto Traduzido</Text>
            <Text style={estilos.statusCurto}>{statusCurto}</Text>
          </View>
          <Text style={estilos.valorTexto}>{textoCompleto || '(grave um video para traduzir)'}</Text>
        </View>

        <View style={estilos.painelBotoes}>
          <TouchableOpacity
            style={[
              estilos.botaoDestaque,
              gravandoVideo || analisandoVideo || !cameraPronta ? estilos.botaoGravando : null,
            ]}
            onPress={() => (gravandoVideo ? solicitarParadaGravacao(true) : iniciarGravacaoVideo())}
            disabled={analisandoVideo || !cameraPronta}
          >
            <Text style={estilos.textoBotaoDestaque}>
              {analisandoVideo
                ? 'Analisando Video...'
                : gravandoVideo
                  ? `Parar e Traduzir (${tempoGravadoSeg}s)`
                  : 'Gravar Video (ate 30s)'}
            </Text>
          </TouchableOpacity>

          <View style={estilos.linhaBotoes}>
            <TouchableOpacity
              style={estilos.botaoAcao}
              onPress={adicionarEspaco}
              disabled={gravandoVideo || analisandoVideo}
            >
              <Text style={estilos.textoBotaoAcao}>Espaco</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={estilos.botaoAcao}
              onPress={apagarUltimo}
              disabled={gravandoVideo || analisandoVideo}
            >
              <Text style={estilos.textoBotaoAcao}>Apagar</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={estilos.botaoAcao}
              onPress={limparTexto}
              disabled={gravandoVideo || analisandoVideo}
            >
              <Text style={estilos.textoBotaoAcao}>Limpar</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={[
              estilos.botaoSecundario,
              !cameraPronta || gravandoVideo || analisandoVideo ? estilos.botaoDesabilitado : null,
            ]}
            onPress={alternarCamera}
            disabled={!cameraPronta || gravandoVideo || analisandoVideo}
          >
            <Text style={estilos.textoBotaoSecundario}>
              {!cameraPronta
                ? 'Trocando Camera...'
                : (tipoCamera === 'front' ? 'Trocar para Camera Traseira' : 'Trocar para Camera Frontal')}
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AplicativoPrincipal />
    </SafeAreaProvider>
  );
}

const estilos = StyleSheet.create({
  telaCheia: {
    flex: 1,
    backgroundColor: '#F8F9FA',
  },
  conteudoScroll: {
    padding: 14,
    alignItems: 'center',
  },
  centralizado: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
    backgroundColor: '#FFFFFF',
  },
  cabecalho: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    marginBottom: 10,
  },
  linhaCabecalho: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  titulo: {
    fontSize: 19,
    fontWeight: 'bold',
    color: '#111827',
  },
  tituloPermissao: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#111827',
    marginBottom: 8,
    textAlign: 'center',
  },
  descricao: {
    fontSize: 14,
    color: '#4B5563',
    textAlign: 'center',
    marginBottom: 16,
  },
  linhaStatus: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  rotuloStatus: {
    fontSize: 12,
    color: '#4B5563',
  },
  areaCamera: {
    width: '100%',
    aspectRatio: 3 / 4,
    maxHeight: 380,
    borderRadius: 8,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: '#F3F4F6',
    marginBottom: 10,
  },
  camera: {
    flex: 1,
  },
  painelResultado: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 12,
    marginBottom: 10,
    minHeight: 74,
  },
  cabecalhoResultado: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  rotuloPainel: {
    fontSize: 12,
    color: '#6B7280',
  },
  statusCurto: {
    fontSize: 12,
    color: '#4B5563',
    fontWeight: '500',
  },
  valorTexto: {
    fontSize: 17,
    color: '#111827',
    fontWeight: '500',
  },
  painelBotoes: {
    width: '100%',
    gap: 8,
  },
  botaoDestaque: {
    backgroundColor: '#111827',
    paddingVertical: 13,
    paddingHorizontal: 20,
    borderRadius: 6,
    alignItems: 'center',
  },
  botaoGravando: {
    backgroundColor: '#4B5563',
  },
  textoBotaoDestaque: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: 'bold',
  },
  botaoSecundario: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    paddingVertical: 10,
    borderRadius: 6,
    alignItems: 'center',
  },
  botaoDesabilitado: {
    opacity: 0.5,
  },
  textoBotaoSecundario: {
    color: '#374151',
    fontSize: 14,
    fontWeight: '500',
  },
  textoPadrao: {
    fontSize: 14,
    color: '#374151',
  },
  linhaBotoes: {
    flexDirection: 'row',
    gap: 6,
    width: '100%',
  },
  botaoAcao: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    paddingVertical: 10,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textoBotaoAcao: {
    color: '#374151',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
});

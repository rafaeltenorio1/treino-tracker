"""O service worker só abre o app sem internet se conhecer todos os arquivos, e os aparelhos
só recebem uma mudança se a versão dele mudar. Estes testes pegam o esquecimento."""

import hashlib
import json
import re
from pathlib import Path

FRONT = Path(__file__).resolve().parents[2] / "front-end"
SW = (FRONT / "sw.js").read_text(encoding="utf-8")

# Não são usados pelo app: licença da fonte e o próprio service worker.
FORA = {"sw.js", "fontes/OFL.txt"}
# Ilustrações deste computador, fora do Git (.gitignore).
PASTA_LOCAL = "img/exercicios/"


def _arquivos() -> list[Path]:
    caminhos = sorted(arquivo for arquivo in FRONT.rglob("*") if arquivo.is_file())
    return [
        arquivo
        for arquivo in caminhos
        if (relativo := arquivo.relative_to(FRONT).as_posix()) not in FORA
        and not relativo.startswith(PASTA_LOCAL)
    ]


def test_service_worker_conhece_todos_os_arquivos():
    esperado = {"/" + arquivo.relative_to(FRONT).as_posix() for arquivo in _arquivos()}
    # A página é servida em "/"; guardar também /index.html seria baixar duas vezes.
    esperado = (esperado - {"/index.html"}) | {"/"}
    lista = re.search(r"const ARQUIVOS = \[(.*?)\];", SW, re.DOTALL).group(1)
    assert set(re.findall(r'"([^"]+)"', lista)) == esperado


def test_versao_do_service_worker_acompanha_os_arquivos():
    resumo = hashlib.sha256()
    for arquivo in _arquivos():
        resumo.update(arquivo.relative_to(FRONT).as_posix().encode() + b"\0" + arquivo.read_bytes())
    versao = resumo.hexdigest()[:12]
    assert f'const VERSAO = "{versao}";' in SW, f'Mude em front-end/sw.js: const VERSAO = "{versao}";'


def test_icones_do_manifesto_existem():
    manifesto = json.loads((FRONT / "manifest.webmanifest").read_text(encoding="utf-8"))
    for icone in manifesto["icons"]:
        assert (FRONT / icone["src"]).is_file(), icone["src"]

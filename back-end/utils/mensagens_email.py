"""Conteúdo dos e-mails da autenticação, em texto puro e HTML.

Todo dado vindo do usuário passa por `escape` no HTML. O HTML usa estilos inline
(clientes de e-mail ignoram <style>) e as cores do tema claro da paleta do app.
"""

from html import escape

from utils.config import settings
from utils.email import ConteudoEmail

MARCA = "Treino"
COR_FUNDO = "#F5F1EA"
COR_SUPERFICIE = "#FFFFFF"
COR_BORDA = "#E3DACB"
COR_TEXTO = "#1C2427"
COR_TEXTO_SECUNDARIO = "#5E6B70"
COR_PRINCIPAL = "#0B7D6D"
COR_TEXTO_PRINCIPAL = "#FFFFFF"

AVISO_NAO_FOI_VOCE = "Se não foi você, troque sua senha imediatamente."


def _link_front(rota: str) -> str:
    return f"{settings.FRONT_URL.rstrip('/')}/#/{rota}"


def _montar(
    assunto: str,
    nome: str | None,
    paragrafos: list[str],
    botao: tuple[str, str] | None = None,
) -> ConteudoEmail:
    saudacao = f"Olá, {nome}." if nome else "Olá."
    linhas_texto = [saudacao, *paragrafos]
    blocos = "".join(f'<p style="margin:0 0 16px">{escape(p)}</p>' for p in paragrafos)

    if botao is not None:
        rotulo, link = botao
        linhas_texto.append(f"{rotulo}: {link}")
        blocos += (
            f'<p style="margin:24px 0"><a href="{escape(link)}" style="background:{COR_PRINCIPAL};'
            f"color:{COR_TEXTO_PRINCIPAL};padding:12px 20px;border-radius:8px;text-decoration:none;"
            f'font-weight:600;display:inline-block">{escape(rotulo)}</a></p>'
            f'<p style="margin:0 0 16px;font-size:12px;color:{COR_TEXTO_SECUNDARIO}">'
            f"Se o botão não funcionar, copie este endereço no navegador: {escape(link)}</p>"
        )

    texto = "\n\n".join([*linhas_texto, MARCA])
    html = (
        f'<!doctype html><html lang="pt-BR"><body style="margin:0;padding:24px;'
        f"background:{COR_FUNDO};font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif;"
        f'color:{COR_TEXTO}">'
        f'<div style="max-width:520px;margin:0 auto;background:{COR_SUPERFICIE};border-radius:12px;'
        f'padding:24px;border:1px solid {COR_BORDA};border-top:6px solid {COR_PRINCIPAL}">'
        f'<h1 style="margin:0 0 16px;font-size:20px">{escape(assunto)}</h1>'
        f'<p style="margin:0 0 16px">{escape(saudacao)}</p>'
        f"{blocos}"
        f'<p style="margin:24px 0 0;font-size:12px;color:{COR_TEXTO_SECUNDARIO}">{MARCA}</p>'
        "</div></body></html>"
    )
    return ConteudoEmail(assunto=assunto, texto=texto, html=html)


def _alerta(assunto: str, nome: str, acontecimento: str, ip: str, aviso: str = AVISO_NAO_FOI_VOCE) -> ConteudoEmail:
    return _montar(assunto, nome, [acontecimento, f"Origem da solicitação: IP {ip}.", aviso])


def verificacao_email(link: str) -> ConteudoEmail:
    # Sem o nome: este e-mail vai para um endereço ainda não confirmado, e o nome foi
    # digitado por quem fez o cadastro. Usá-lo deixaria qualquer pessoa mandar um texto
    # seu, com a nossa marca, para o e-mail de outra.
    return _montar(
        "Confirme seu e-mail",
        None,
        [
            f"Confirme que este endereço é seu para começar a usar o {MARCA}. "
            f"O link vale por {settings.TOKEN_VERIFICACAO_HORAS} horas.",
            "Se você não criou uma conta, ignore este e-mail: cadastros não confirmados "
            f"são apagados em {settings.CADASTRO_NAO_VERIFICADO_DIAS} dias.",
        ],
        ("Confirmar e-mail", link),
    )


def tentativa_de_cadastro(nome: str) -> ConteudoEmail:
    return _montar(
        "Tentativa de cadastro com seu e-mail",
        nome,
        [
            f"Alguém tentou criar uma conta no {MARCA} com este e-mail, que já está cadastrado. "
            "Nenhuma conta nova foi criada e nada mudou na sua.",
            f"Se foi você, é só entrar: {_link_front('entrar')}",
            "Se você não lembra a senha, ou se não reconhece esta conta, redefina a senha pelo "
            "botão abaixo. Isso também confirma que o e-mail é seu.",
        ],
        ("Redefinir senha", _link_front("esqueci-senha")),
    )


def redefinir_senha(nome: str, link: str) -> ConteudoEmail:
    return _montar(
        "Redefinição de senha",
        nome,
        [
            "Recebemos um pedido para redefinir a senha da sua conta. "
            f"O link vale por {settings.TOKEN_REDEFINIR_SENHA_MIN} minutos e só pode ser usado uma vez.",
            "Se não foi você, ignore este e-mail: sua senha continua a mesma.",
        ],
        ("Redefinir senha", link),
    )


def senha_trocada(nome: str, ip: str) -> ConteudoEmail:
    return _alerta(
        "Sua senha foi alterada",
        nome,
        "A senha da sua conta foi alterada e as outras sessões abertas foram encerradas.",
        ip,
    )


def senha_redefinida(nome: str, ip: str) -> ConteudoEmail:
    return _alerta(
        "Sua senha foi redefinida",
        nome,
        "A senha da sua conta foi redefinida pelo link enviado por e-mail "
        "e todas as sessões abertas foram encerradas.",
        ip,
        # Quem redefiniu teve acesso a este e-mail: trocar só a senha do app não basta.
        aviso="Se não foi você, alguém acessou este e-mail: troque a senha do e-mail "
        "e depois use \"Esqueci a senha\" para recuperar sua conta.",
    )


def conta_excluida(nome: str, ip: str) -> ConteudoEmail:
    return _montar(
        "Sua conta foi excluída",
        nome,
        [
            "Sua conta e todos os dados registrados nela foram excluídos.",
            f"Origem da solicitação: IP {ip}.",
            "Se não foi você, alguém conhecia sua senha: troque-a nos outros serviços "
            "em que você a usa.",
        ],
    )


def bloqueio_por_tentativas(nome: str) -> ConteudoEmail:
    return _montar(
        "Tentativas de acesso bloqueadas",
        nome,
        [
            "Houve várias tentativas seguidas com senha incorreta na sua conta. "
            f"Por segurança, novas tentativas ficam bloqueadas por {settings.LOGIN_JANELA_MIN} minutos.",
            "Se foi você, aguarde e tente de novo. Se não foi, alguém pode estar tentando "
            "adivinhar sua senha: troque-a assim que conseguir entrar.",
        ],
    )

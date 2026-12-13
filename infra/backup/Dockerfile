# Imagem dos serviços de backup (postgres-backup e backup-offsite): a imagem oficial de cada um + os scripts de
# scripts/backup embutidos em /scripts. Antes os scripts eram montados do repositório (../scripts/backup), o que
# quebra em orquestradores que só levam a pasta infra/ para o servidor (o Coolify copia só o diretório base): o
# container subia sem os scripts e reiniciava em loop. Embutidos, a versão dos scripts é sempre a do commit em produção.
# A imagem de base vem do compose (BASE_IMAGE), travada lá por versão.
ARG BASE_IMAGE
FROM ${BASE_IMAGE}
COPY scripts/backup /scripts

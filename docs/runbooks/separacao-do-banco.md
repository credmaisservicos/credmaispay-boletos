# Capacidade e separação do banco

Aplicativo, Supabase e worker de visão compartilham a VPS. Avalie a separação quando a CPU ou a RAM mantiverem uso acima de 70% ou quando houver mais de 500 lojas ativas. Para medir uso sustentado, proponha ao responsável pela infraestrutura três janelas de pico de 30 minutos em dias úteis distintos. Registre uso do host e dos serviços do projeto, latência das listas, idade da fila, disco, swap e conexões. Use a mesma definição de loja ativa do painel e registre o período da contagem. [Plano mestre · Fase 9](../PLANO-MESTRE-CODEX.md)

## Destino proposto

- PostgreSQL primário dedicado e réplica física assíncrona em outro host, com a mesma versão principal, arquitetura e extensões do Supabase. Conexões privadas e TLS, credenciais separadas para clientes, aplicação e replicação, e porta do banco restrita aos serviços autorizados.
- Mantenha um roteiro próprio de backup e restauração para o Storage, a configuração e os segredos. O `pg_dumpall` atual continua útil para a restauração lógica. A réplica e a recuperação para um instante exigem base física e sequência contínua de WAL arquivada fora do primário. Monitore atraso da réplica, falhas de arquivo e retenção de WAL em slots. [Réplica física](https://www.postgresql.org/docs/17/warm-standby.html) · [Arquivamento e recuperação](https://www.postgresql.org/docs/17/continuous-archiving.html) · [Backup externo](backup-externo.md)
- Dimensione o novo banco com dados de carga e margem para backup, retenção de WAL e migrações. Observe o worker separadamente. A reserva atual de visão é de 0,75 vCPU e 768 MB. Compare o tempo e o acúmulo de OCR antes de mover o worker. [Operação da visão](../operacao-visao.md)

## Ensaio e corte autorizado

1. Inventarie consumidores, funções, extensões, papéis, migrações, buckets, volumes, rotinas e versões. Prepare o destino e a réplica em rede isolada e teste a restauração com um backup verificado. Ensaie a troca com dados sintéticos, inicialização e retorno. Registre o tempo e a perda observada para conferência das metas de D17.
2. Antes do corte, confirme os responsáveis e a janela de manutenção. Suspenda os produtores de escrita do projeto, incluindo crons e webhooks. Preserve os eventos pendentes para reenvio ou processamento com o mesmo identificador. Tire e verifique o backup final de banco e Storage. Aguarde o destino alcançar o LSN final e isole o antigo primário antes de promover o destino.
3. Aponte Auth, PostgREST, Storage, Realtime, rotinas e aplicação para o novo primário. Confira a mesma versão do esquema, permissões e políticas, contagens e valores agregados de controle, `/api/ready`, sessão, documento privado, fila e conciliação. Retome as escritas e rotinas por etapa, com acompanhamento do atraso da réplica, do tempo de resposta e da drenagem das filas.
4. Antes de liberar escritas no destino, a reversão pode restaurar os endpoints do primário anterior, conservado sem tráfego. Depois da primeira escrita, isole o primário em uso e preserve seus dados. Para trocar novamente, sincronize a origem antiga à nova linha do tempo ou restaure um backup verificado, confira a posição e reconcilie os eventos financeiros antes de reabrir.

O documento aguarda aprovação da infraestrutura. As metas propostas de perda de até 24 horas e retorno em até 4 horas aguardam D17 e medição em ensaio.

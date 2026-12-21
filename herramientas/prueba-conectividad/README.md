# Prueba de conectividad hacia el RNDC

Lambda temporal `poseidon-prueba-conectividad`. Corre en la **misma red que el worker** (subredes privadas, `poseidon-sg-lambda`,
NAT) y comprueba, **sin enviar credenciales ni XML**:
1. La **IP pública de salida** (la que vería el RNDC).
2. La resolución DNS de los hosts del RNDC (pruebas y producción).
3. Si abre una conexión **TCP** a los puertos **8080** (SOAP del RNDC) y 443.

Sin API Gateway ni disparadores: se invoca a mano.

## Uso
```bash
cd lambdas-fuentes/herramientas/prueba-conectividad
sam build && sam deploy
aws lambda invoke --function-name poseidon-prueba-conectividad --region us-east-1 salida.json && cat salida.json
# opcional: otros hosts o puertos
aws lambda invoke --function-name poseidon-prueba-conectividad --region us-east-1 --cli-binary-format raw-in-base64-out \
  --payload '{"hosts":["rndcpruebas.mintransporte.gov.co"],"puertos":[8080]}' salida.json
# al terminar, borrar el stack
aws cloudformation delete-stack --stack-name lambda-poseidon-prueba-conectividad-stack --region us-east-1
```

## Cómo leer el resultado
- `TCP 8080 = ABIERTO`: la NAT y los firewalls dejan pasar el SOAP del RNDC.
- `TIMEOUT`: algo filtra el puerto (NAT que solo reenvía 443, SG o firewall).
- `ipPublicaDeSalida`: compararla con la IP colombiana esperada (VPN o proxy). Si es una IP de AWS en EE. UU., el RNDC de pruebas puede rechazarla.
- Un `ABIERTO` no prueba que el RNDC acepte la IP ni las credenciales: solo que el puerto es alcanzable.

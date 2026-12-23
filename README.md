# Documentación de Poseidon (backend RNDC)

Documentos y herramientas de apoyo del despliegue de las lambdas de Poseidon (Hidrasoft S.A.S.).

## docs/
- `TAREAS-LAMBDAS-RESTANTES.md`: estado y pendientes de cada lambda y del worker RNDC.
- `POSEIDON-GUIA-DESPLIEGUE-LAMBDAS.md`: guía de despliegue de las lambdas.
- `POSEIDON_Guia_Deploy_RNDC_Backend.md`: integración con el RNDC (proxy en Bogotá, selector de ambiente).
- `INSTRUCCIONES-SECRETO-RNDC.md`: cómo crear el secreto con las credenciales del RNDC.
- `LEEME.md`: contenido de la entrega original.
- `MANUAL-DE-USUARIO-POSEIDON.docx`: manual de usuario del sistema (paso a paso, con marcadores de imagen y ejemplo completo en el Anexo C).
- `GUIA-SESION-CLIENTE-DESDE-CERO.md`: guion de la sesión guiada con el cliente (crear todo desde la pantalla, de cero, hasta la remesa radicada).

## herramientas/
- `prueba-conectividad/`: lambda temporal para probar la salida hacia el RNDC y el proxy (despliegue con SAM; borrar el stack al terminar).
- `validar-swagger.rb`: verificador de los contratos `swagger.yaml` de cada lambda.

Los repositorios de código: `lambda-poseidon-<nombre>` (una por lambda) y `lambda-poseidon-worker-RNDC`.

**No subir contraseñas, tokens ni credenciales a este repositorio.**
